/**
 * Gets transcripts for the videos waiting for one, part by part, while the
 * page is open. What's done is kept, so it goes on where it left off.
 */

import {
  changed,
  database,
  getKeys,
  type Job,
  onChange,
  type Video,
} from "./db";
import { TIMEOUT, transcribe } from "./gemini";
import { canTranscribe, getHindiLetters, storeTranscript } from "./library";
import { Problem } from "./problem";
import { groupLines } from "./transcript-text";

const MINUTE = 60_000;
// In trials, one in four parts of ten minutes had speech missing deep into
// long videos, and none of five.
export const PART_SECONDS = 300;
/** A shorter rest than this is done along with the part before it. */
const MIN_PART_SECONDS = 60;
const MAX_ATTEMPTS = 8;
/** For putting videos of unknown length in order. */
const USUAL_SECONDS = 900;
/** After this many, a transcript that may lack something beats none. */
const CAREFUL_ATTEMPTS = 2;
const MAX_BACKOFF_MINUTES = 30;
/** How soon to look again whether a limit that isn't the daily one is over. */
const LIMIT_MINUTES = 15;
const MIN_LIMIT_MINUTES = 5;
const BAD_KEY_MINUTES = 60;

let started = false;

/** Work through the list for as long as this page is open. */
export function startQueue() {
  if (started) return;
  started = true;

  const run = async () => {
    // Whatever was being worked on has stopped along with that tab.
    await releaseAll();
    for (;;) {
      let wait: number;
      try {
        wait = await transcribeNextPart();
      } catch (error) {
        console.error(error);
        wait = MINUTE / 2;
      }
      if (wait > 0) await changeOr(wait);
    }
  };

  // Only one tab works at a time. When it's closed, another takes over.
  if (navigator.locks) void navigator.locks.request("ctrlvid-queue", run);
  else void run();
}

/** Until something changes, or for so long. */
function changeOr(milliseconds: number) {
  return new Promise<void>((resolve) => {
    const finish = () => {
      clearTimeout(timer);
      stop();
      resolve();
    };
    const timer = setTimeout(finish, Math.min(milliseconds, 5 * MINUTE));
    const stop = onChange(finish);
  });
}

async function releaseAll() {
  const tx = (await database()).transaction("jobs", "readwrite");
  let released = false;
  for (const job of await tx.store.getAll()) {
    if (!job.busyUntil) continue;
    await tx.store.put({ ...job, busyUntil: null });
    released = true;
  }
  await tx.done;
  if (released) changed();
}

/**
 * Write down one part of a video.
 *
 * Returns how long to wait before the next, in milliseconds: 0 if there may
 * be more to do right away.
 */
export async function transcribeNextPart(): Promise<number> {
  const { gemini } = await getKeys();
  const next = gemini && (await claimNext());
  if (!next) return 5 * MINUTE;
  if (typeof next === "number") return next;

  const { job, video } = next;
  const length = video.durationSeconds ?? Infinity;
  const lengthKnown = length !== Infinity;
  const start = job.doneSeconds;
  // Something that keeps failing may work in smaller pieces.
  let end = start + PART_SECONDS / (job.attempts ? 2 : 1);
  if (end > length - MIN_PART_SECONDS) end = length;

  try {
    const { lines, endsAt } =
      end > start
        ? await transcribe(gemini, video.id, start, end, {
            acceptDoubtful: job.attempts >= CAREFUL_ATTEMPTS,
            lengthKnown,
            hindi: await getHindiLetters(),
          })
        : { lines: [], endsAt: null };
    if (endsAt !== null) await setLength(video.id, endsAt);
    await savePart(job, lines, end, endsAt !== null || end >= length);
  } catch (error) {
    await recordFailure(job, error);
  }
  return 0;
}

/**
 * Take the video with the least left to do, so short ones are ready soon.
 *
 * Returns how long until one is, if all are on hold.
 */
async function claimNext(): Promise<{ job: Job; video: Video } | number> {
  const now = Date.now();
  const tx = (await database()).transaction(["jobs", "videos"], "readwrite");
  const jobs = tx.objectStore("jobs");
  let best: { job: Job; video: Video; left: number } | undefined;
  let resumeAt = Infinity;

  for (const job of await jobs.getAll()) {
    const video = await tx.objectStore("videos").get(job.videoId);
    if (job.failed || !video || !canTranscribe(video)) continue;
    if (job.resumeAt && job.resumeAt > now) {
      resumeAt = Math.min(resumeAt, job.resumeAt);
      continue;
    }
    const left = (video.durationSeconds ?? USUAL_SECONDS) - job.doneSeconds;
    if (!best || left < best.left) best = { job, video, left };
  }

  if (!best) {
    await tx.done;
    return resumeAt === Infinity ? 5 * MINUTE : resumeAt - now;
  }
  const { video } = best;
  // Two tries, one per model, fit in this.
  const job = { ...best.job, resumeAt: null, busyUntil: now + 2.5 * TIMEOUT };
  await jobs.put(job);
  await tx.done;
  changed();
  return { job, video };
}

async function setLength(videoId: string, durationSeconds: number) {
  const tx = (await database()).transaction("videos", "readwrite");
  const video = await tx.store.get(videoId);
  if (video) await tx.store.put({ ...video, durationSeconds });
  await tx.done;
}

async function savePart(
  job: Job,
  lines: Job["lines"],
  end: number,
  done: boolean,
) {
  const all = [...job.lines, ...lines];

  if (!done) {
    await updateJob(job.videoId, () => ({
      lines: all,
      doneSeconds: end,
      attempts: 0,
      problem: null,
    }));
    return;
  }

  const passages = groupLines(all);
  if (passages.length === 0) {
    await updateJob(job.videoId, () =>
      givenUp("Nobody seems to speak in this video."),
    );
    // It may have been stopped, or replaced by one that was pasted.
  } else if (await (await database()).get("jobs", job.videoId)) {
    await storeTranscript({ videoId: job.videoId, byAi: true, passages });
  }
}

const givenUp = (problem: string): Partial<Job> => ({
  failed: true,
  problem,
  // Trying again starts over.
  doneSeconds: 0,
  lines: [],
});

/** Change a job that was worked on, unless it was stopped meanwhile. */
async function updateJob(
  videoId: string,
  change: (job: Job) => Partial<Job>,
) {
  const tx = (await database()).transaction("jobs", "readwrite");
  const job = await tx.store.get(videoId);
  if (job) {
    await tx.store.put({
      ...job,
      busyUntil: null,
      resumeAt: null,
      ...change(job),
    });
  }
  await tx.done;
  changed();
}

/** Decide whether everything waits, this one retries, or it's given up. */
async function recordFailure({ videoId }: Job, error: unknown) {
  if (!(error instanceof Problem)) {
    console.error(error);
    await updateJob(videoId, () => givenUp("Something went wrong."));
    return;
  }

  const now = Date.now();
  const until = limitEnds(error, now);
  if (until !== null) {
    await pauseAll(until, error.message);
    return;
  }

  await updateJob(videoId, ({ attempts }) => {
    if (error.reason === "doubtful") return { attempts: attempts + 1 };
    if (error.reason === "unavailable" && attempts < MAX_ATTEMPTS) {
      const minutes = Math.min(2 ** attempts, MAX_BACKOFF_MINUTES);
      return {
        attempts: attempts + 1,
        problem: error.message,
        resumeAt: now + minutes * MINUTE,
      };
    }
    return givenUp(error.message);
  });
}

/** When to go on, if the problem is the same for every video. */
function limitEnds(error: Problem, now: number): number | null {
  if (error.reason === "day_limit") return nextQuotaReset(now);
  if (error.reason === "bad_key") return now + BAD_KEY_MINUTES * MINUTE;
  if (error.reason !== "limit") return null;
  if (error.retryAfter === null) return now + LIMIT_MINUTES * MINUTE;
  return (
    now + Math.max(error.retryAfter * 1000, MIN_LIMIT_MINUTES * MINUTE)
  );
}

/** Hold up every job, as they all share one key and its limit. */
async function pauseAll(until: number, problem: string) {
  const tx = (await database()).transaction("jobs", "readwrite");
  for (const job of await tx.store.getAll()) {
    if (!job.failed) {
      await tx.store.put({ ...job, busyUntil: null, resumeAt: until, problem });
    }
  }
  await tx.done;
  changed();
}

const pacific = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/Los_Angeles",
  hourCycle: "h23",
  hour: "numeric",
  minute: "numeric",
  second: "numeric",
});

/** Google's days all start at midnight Pacific Time. */
export function nextQuotaReset(now: number): number {
  const secondsInto = (time: number) => {
    const parts = pacific.formatToParts(time);
    const read = (type: string) =>
      Number(parts.find((part) => part.type === type)!.value);
    return (read("hour") * 60 + read("minute")) * 60 + read("second");
  };
  const whole = now - (now % 1000);
  const guess = whole + (86_400 - secondsInto(now)) * 1000;
  // Off by an hour on the days the clocks change.
  const off = secondsInto(guess);
  return off === 0
    ? guess
    : guess + (off > 43_200 ? 86_400 - off : -off) * 1000;
}
