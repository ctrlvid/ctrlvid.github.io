/**
 * Has an AI service write something.
 *
 * Gemini can take in hours of transcripts at once. Groq's free plan can't, so
 * that only gets short texts.
 */

import type { Keys } from "./db";
import { BACKUP_MODEL, MODEL } from "./gemini";
import { Problem } from "./problem";

// Someone is waiting, and there may be others to ask.
const TIMEOUT = 25_000;
/** Long texts take longer to go through. */
const READ_TIMEOUT = 60_000;
const GEMINI = "https://generativelanguage.googleapis.com/v1beta/openai";

type Service = {
  name: string;
  url: string;
  key: string;
  model: string;
};

export function services(keys: Keys): Service[] {
  return [
    {
      name: "Groq",
      url: "https://api.groq.com/openai/v1",
      key: keys.groq,
      model: "openai/gpt-oss-120b",
    },
    { name: "Gemini", url: GEMINI, key: keys.gemini, model: MODEL },
    { name: "Gemini", url: GEMINI, key: keys.gemini, model: BACKUP_MODEL },
  ].filter((service): service is Service => !!service.key);
}

export type Write = (
  instructions: string,
  message: string,
  maxTokens: number,
) => Promise<string>;

export type Assistant = {
  /** For short texts: Groq if there's a key, then Gemini. */
  write: Write;
  /** For very long ones. Missing without a Gemini key. */
  read: Write | null;
  /** Set if another service can step in when Gemini doesn't respond. */
  hasOther?: boolean;
};

export const assistant = (keys: Keys): Assistant => ({
  write: writer(services(keys), TIMEOUT),
  read: keys.gemini
    ? writer(services({ gemini: keys.gemini }), READ_TIMEOUT)
    : null,
  hasOther: !!keys.groq,
});

/** Asks the first one, or the next if that has no room for us. */
function writer(available: Service[], timeout: number): Write {

  return async (...request) => {
    let first: unknown = new Problem(
      "Asking needs a free Gemini key. Add it in Settings first.",
      "no_key",
    );
    for (const [index, service] of available.entries()) {
      try {
        return await write(service, timeout, ...request);
      } catch (error) {
        if (index === 0) first = error;
        if (
          !(error instanceof Problem) ||
          !["limit", "unavailable"].includes(error.reason)
        ) {
          break;
        }
      }
    }
    throw first;
  };
}

async function write(
  { name, url, key, model }: Service,
  timeout: number,
  instructions: string,
  message: string,
  maxTokens: number,
): Promise<string> {
  let response: Response;
  let text: string;
  try {
    response = await fetch(`${url}/chat/completions`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${key}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        model,
        messages: [
          { role: "system", content: instructions },
          { role: "user", content: message },
        ],
        // Stay close to the sources rather than being inventive.
        temperature: 0.2,
        max_completion_tokens: maxTokens,
        reasoning_effort: "low",
      }),
      signal: AbortSignal.timeout(timeout),
    });
    text = await response.text();
  } catch {
    throw silent(name);
  }

  const { status } = response;
  // Google sends 400 for a wrong key.
  if (
    [401, 403].includes(status) ||
    (status === 400 && text.includes("API key"))
  ) {
    throw new Problem(
      `${name} didn't accept its key. Add it again in Settings.`,
      "bad_key",
    );
  }
  if (status === 429) {
    const wait = Number(response.headers.get("retry-after")) || null;
    throw new Problem(
      `${name}'s limit is used up. ${whenToTry(wait)}`,
      "limit",
      wait,
    );
  }
  if (status >= 500) throw silent(name);
  if (!response.ok) {
    console.error(`${name}:`, status, text.slice(0, 500));
    throw new Problem(`${name} couldn't answer that.`, "rejected");
  }

  try {
    const content = JSON.parse(text).choices[0].message.content;
    return String(content ?? "").trim();
  } catch {
    throw silent(name);
  }
}

const silent = (name: string) =>
  new Problem(`${name} isn't responding. Try again.`, "unavailable");

function whenToTry(seconds: number | null): string {
  if (seconds === null) return "Try again later.";
  const minutes = Math.round(seconds / 60);
  if (minutes < 1) return "Try again in a minute.";
  if (minutes < 60) return `Try again in about ${minutes + 1} minutes.`;
  return `Try again in about ${Math.round(minutes / 60) + 1} hours.`;
}

/** Try a key out, for free. */
export async function checkGroqKey(key: string) {
  const unreachable = new Problem(
    "Couldn't reach Groq to check the key. Try again in a minute.",
    "unavailable",
  );
  let status: number;
  try {
    ({ status } = await fetch("https://api.groq.com/openai/v1/models", {
      headers: { authorization: `Bearer ${key}` },
      signal: AbortSignal.timeout(20_000),
    }));
  } catch {
    throw unreachable;
  }
  if ([400, 401, 403].includes(status)) {
    throw new Problem(
      "Groq didn't accept this key. Copy the whole key and try again.",
      "bad_key",
    );
  }
  if (status >= 500) throw unreachable;
}
