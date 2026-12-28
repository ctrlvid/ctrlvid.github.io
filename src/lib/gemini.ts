/**
 * Has Google's Gemini write down what is said in a YouTube video.
 *
 * Gemini opens public YouTube videos itself, given their address. Nothing is
 * downloaded from YouTube here.
 */

import type { HindiLetters, Line } from "./db";
import { Problem } from "./problem";

const HOST = "https://generativelanguage.googleapis.com/v1beta";
export const MODEL = "gemini-3.5-flash-lite";
/** Used while the one above is too busy, or at its limit. */
export const BACKUP_MODEL = "gemini-3.1-flash-lite";
// Five minutes of speech are about 2,000 tokens in English, more in Hindi.
const MAX_TOKENS = 16_000;
export const TIMEOUT = 120_000;
/** How far outside the part asked for a time may be, in seconds. */
const SLACK = 15;
/** How much a second of sound counts for, with both models. */
const TOKENS_PER_SECOND = 25;
/** A longer silence may be speech that was skipped. */
const MAX_GAP = 120;

const NO_SPEECH = "NO_SPEECH";
const INSTRUCTIONS = `Transcribe everything said in this part of the video, word for word, in the language spoken. Start a new line about every 15 seconds, beginning with the time in the full video it is said at, in minutes and seconds, like [07:45] or [83:05]. Write only the transcript. Leave nothing out and don't summarize, but skip music and anything sung. If nobody speaks, reply with just ${NO_SPEECH}.
`;
// Without this, it's chance which letters come out.
const HINDI: Record<HindiLetters, string> = {
  english: `If Hindi is spoken, write it in English letters, the way people type it in chats, like: Naya phone kharidne mein aajkal koi khaas excitement nahi hai. Never use Hindi (Devanagari) letters. Don't translate anything, and write every other language in its own letters.
`,
  hindi: `If Hindi is spoken, write it in Hindi (Devanagari) letters, also the English words in it, like: नया फोन खरीदने में आजकल कोई खास एक्साइटमेंट नहीं है। Don't translate anything, and write every other language in its own letters.
`,
};

const LINE = /^\s*\[(?:(\d{1,2}):)?(\d{1,4}):(\d{1,2})(?:\.\d+)?(?:\]|:\s)\s*(.*)$/;

type Part = {
  /** Empty if nobody speaks in it. */
  lines: Line[];
  /** Where the video ends, if that's within this part. */
  endsAt: number | null;
};

/**
 * Write down one part of a video.
 *
 * If it isn't known how long the video is, parts can be asked for until one
 * says where it ends.
 */
export async function transcribe(
  key: string,
  videoId: string,
  start: number,
  end: number,
  {
    acceptDoubtful = false,
    lengthKnown = true,
    hindi = "english" as HindiLetters,
  } = {},
): Promise<Part> {
  let reply: Awaited<ReturnType<typeof post>>;
  try {
    reply = await ask(key, videoId, start, end, hindi);
  } catch (error) {
    // There's nothing left to hear.
    if (
      !lengthKnown &&
      start > 0 &&
      error instanceof Problem &&
      error.reason === "rejected"
    ) {
      return { lines: [], endsAt: start };
    }
    throw error;
  }

  let endsAt: number | null = null;
  if (!lengthKnown && reply.heard !== null && reply.heard < end - start - 2) {
    endsAt = start + Math.max(1, Math.round(reply.heard));
    // Something said later shows that it goes on, whatever was counted.
    const last = readLines(reply.text, start, end).lines?.at(-1);
    if (last && last[0] > endsAt + SLACK) endsAt = null;
  }
  const { lines, sure } = readLines(reply.text, start, endsAt ?? end);

  if (lines === null) throw busy();
  if (!sure && lines.length > 0 && !acceptDoubtful) {
    throw new Problem("Google left something out.", "doubtful");
  }
  return { lines, endsAt };
}

/** Ask the main model, or the backup if that has no room for us. */
async function ask(...part: [string, string, number, number, HindiLetters]) {
  try {
    return await post(MODEL, ...part);
  } catch (error) {
    if (
      !(error instanceof Problem) ||
      !["unavailable", "limit", "day_limit"].includes(error.reason)
    ) {
      throw error;
    }
    try {
      return await post(BACKUP_MODEL, ...part);
    } catch {
      throw error;
    }
  }
}

async function post(
  model: string,
  key: string,
  videoId: string,
  start: number,
  end: number,
  hindi: HindiLetters,
) {
  let response: Response;
  let text: string;
  try {
    response = await fetch(`${HOST}/interactions`, {
      method: "POST",
      headers: { "x-goog-api-key": key, "content-type": "application/json" },
      body: JSON.stringify({
        model,
        input: [
          {
            type: "video",
            uri: `https://www.youtube.com/watch?v=${videoId}`,
            processing: {
              type: "static",
              start_offset: `${start}s`,
              end_offset: `${end}s`,
              content_layers: ["audio"],
            },
          },
          { type: "text", text: INSTRUCTIONS + HINDI[hindi] },
        ],
        generation_config: { max_output_tokens: MAX_TOKENS },
      }),
      signal: AbortSignal.timeout(TIMEOUT),
    });
    text = await response.text();
  } catch {
    throw busy();
  }

  if (!response.ok) throw refusal(response.status, text);
  return readReply(text);
}

type Reply = {
  status: string;
  usage?: { input_tokens_by_modality?: { modality: string; tokens: number }[] };
  steps: { type: string; content?: { type: string; text?: string }[] }[];
};

/**
 * The text of a finished reply, or nothing if it was cut short. Also how many
 * seconds of the video were heard, if it says so.
 */
function readReply(reply: string): { text: string; heard: number | null } {
  try {
    const { status, steps, usage }: Reply = JSON.parse(reply);
    if (status !== "completed") return { text: "", heard: null };
    const text = steps
      .filter((step) => step.type === "model_output")
      .flatMap((step) => step.content ?? [])
      .filter((part) => part.type === "text")
      .map((part) => part.text ?? "")
      .join("");
    const heard = (usage?.input_tokens_by_modality ?? [])
      .filter(({ modality }) => modality !== "text")
      .reduce((sum, { tokens }) => sum + tokens, 0);
    return { text, heard: heard > 0 ? heard / TOKENS_PER_SECOND : null };
  } catch {
    return { text: "", heard: null };
  }
}

const busy = () => new Problem("Google is busy.", "unavailable");

const BAD_KEY =
  "Google didn't accept the Gemini key. Add it again in Settings.";

export function refusal(status: number, text: string): Problem {
  // A wrong key comes back as a bad request.
  if (status === 401 || (status === 400 && text.includes("API key"))) {
    return new Problem(BAD_KEY, "bad_key");
  }
  if (status === 403) {
    return new Problem(
      "Google can't open this video. It may be private, for members only or age-restricted.",
      "not_public",
    );
  }
  if (status === 429) {
    const wait = /retry in ([\d.]+) ?s/.exec(text);
    return /per[\s_-]?day|daily/i.test(text)
      ? new Problem("Google's free limit for today is used up.", "day_limit")
      : new Problem(
          "Google's limit is used up for now.",
          "limit",
          wait ? Number(wait[1]) : null,
        );
  }
  if (status >= 500) return busy();
  console.error("Gemini:", status, text.slice(0, 500));
  return new Problem("Google couldn't process this video.", "rejected");
}

/** Try a key out, for free. */
export async function checkGeminiKey(key: string) {
  let response: Response;
  try {
    response = await fetch(`${HOST}/models?pageSize=1`, {
      headers: { "x-goog-api-key": key },
      signal: AbortSignal.timeout(20_000),
    });
  } catch {
    throw unreachable();
  }
  if ([400, 401, 403].includes(response.status)) {
    throw new Problem(
      "Google didn't accept this key. Copy the whole key and try again.",
      "bad_key",
    );
  }
  if (response.status >= 500) throw unreachable();
}

const unreachable = () =>
  new Problem(
    "Couldn't reach Google to check the key. Try again in a minute.",
    "unavailable",
  );

/**
 * Read a transcript of one part, or null if that's not what it is.
 *
 * Also tells whether it can be trusted. In trials with videos of several
 * hours, about one in ten had times that ran off, or skipped minutes.
 */
export function readLines(
  written: string,
  start: number,
  end: number,
): { lines: [number, string][] | null; sure: boolean } {
  const found: [number, string][] = [];

  for (const line of written.replaceAll("\0", " ").split(/\r\n|[\n\r]/)) {
    const match = LINE.exec(line);
    if (match) {
      const [, hours, minutes, seconds, words] = match;
      const time =
        (Number(hours ?? 0) * 60 + Number(minutes)) * 60 + Number(seconds);
      found.push([time, words.trim()]);
    } else if (found.length > 0 && line.trim()) {
      const last = found[found.length - 1];
      last[1] = `${last[1]} ${line.trim()}`.trim();
    }
  }

  if (found.length === 0) {
    return written.includes(NO_SPEECH)
      ? { lines: [], sure: true }
      : { lines: null, sure: false };
  }

  const placed = fit(
    found.map(([time]) => time),
    start,
    end,
  );
  const lines = found
    .map(([, words], index): [number, string] => [
      placed.times[index],
      words.replaceAll(NO_SPEECH, "").trim(),
    ])
    .filter(([, words]) => words);

  let { sure } = placed;
  if (lines.length > 0) {
    const known = [start, ...lines.map(([time]) => time), end];
    sure &&= known.every(
      (time, index) => index === 0 || time - known[index - 1] <= MAX_GAP,
    );
  }
  return { lines, sure };
}

/** Put times within a part, and tell whether they made sense. */
function fit(times: number[], start: number, end: number) {
  // As they should be, without the hours, or counted from somewhere else.
  const shifts = [];
  for (let shift = 0; shift <= start; shift += 3600) shifts.push(shift);
  shifts.push(start - times[0]);
  // One odd time among many is no reason for doubt.
  const allowed = Math.max(
    Math.floor(times.length / 20),
    times.length >= 3 ? 1 : 0,
  );

  for (const shift of shifts) {
    const shifted = times.map((time) => time + shift);
    const fits = shifted.map(
      (time) => time >= start - SLACK && time <= end + SLACK,
    );
    if (fits.filter((ok) => !ok).length <= allowed) {
      let latest = start;
      return {
        times: shifted.map((time, index) => {
          if (fits[index]) latest = Math.max(latest, Math.min(time, end));
          return latest;
        }),
        sure: true,
      };
    }
  }

  // They ran off, so spread them out over the part instead.
  const first = Math.min(...times);
  const scale = (end - start) / (Math.max(...times) - first);
  let latest = start;
  return {
    times: times.map((time) => {
      latest = Math.max(latest, start + Math.round((time - first) * scale));
      return latest;
    }),
    sure: false,
  };
}
