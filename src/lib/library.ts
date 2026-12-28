/** Everything that changes the library. */

import { checkGroqKey } from "./ai";
import { checkChannels } from "./channels";
import {
  changed,
  type Collection,
  database,
  getKeys,
  type HindiLetters,
  type Job,
  type KeyName,
  type Transcript,
  type Video,
} from "./db";
import { checkGeminiKey } from "./gemini";
import { Problem } from "./problem";
import { parseTranscript } from "./transcript-text";
import { fetchTitles, fetchVideos, readVideoId } from "./youtube";

const DAY = 24 * 60 * 60 * 1000;
// YouTube wants its details to be at most 30 days old.
const REFRESH_AFTER = 25 * DAY;
const MAX_LINKS = 500;
/** "Me at the zoo". Looking it up costs 1 of the day's 10,000 units. */
const KNOWN_VIDEO = "jNQXAC9IVRw";

const AUTOMATIC = "automaticTranscripts";
const HINDI_LETTERS = "hindiLetters";
const MAX_NAME = 120;

export type Added = {
  added: number;
  already: number;
  /** Links that aren't to videos, and videos YouTube won't show. */
  problems: string[];
};

export async function addVideos(links: string): Promise<Added> {
  const given = links.split(/[\s,]+/).filter(Boolean);
  if (given.length === 0) {
    throw new Problem("Paste at least one YouTube link.", "empty");
  }
  if (given.length > MAX_LINKS) {
    throw new Problem(
      `That's ${given.length} links. Add up to ${MAX_LINKS} at a time.`,
      "too_many",
    );
  }

  const read = given.map((link) => ({ link, id: readVideoId(link) }));
  const problems = read
    .filter(({ id }) => id === null)
    .map(({ link }) => `${link}: not a YouTube video link`);
  const ids = [...new Set(read.flatMap(({ id }) => id ?? []))];
  const { youtube, gemini } = await getKeys();
  const found = youtube
    ? await fetchVideos(youtube, ids)
    : await fetchTitles(ids);

  const tx = (await database()).transaction(
    ["videos", "jobs", "settings"],
    "readwrite",
  );
  const videos = tx.objectStore("videos");
  const automatic =
    !!gemini && (await tx.objectStore("settings").get(AUTOMATIC)) === true;
  let added = 0;
  let already = 0;

  // The first link ends up first, as the newest addition.
  for (const [index, id] of ids.entries()) {
    const video = found.get(id);
    if (!video) {
      problems.push(
        `${id}: private or deleted${youtube ? "" : ", or only shown with a YouTube key"}`,
      );
      continue;
    }
    const existing = await videos.get(id);
    if (existing) {
      already++;
    } else {
      added++;
      if (automatic && wantsTranscript(video)) {
        await tx.objectStore("jobs").put(newJob(id));
      }
    }
    await videos.put({
      // Without a key less is known than there may already be.
      ...(existing && video.titleOnly ? existing : video),
      savedAt: existing?.savedAt ?? video.savedAt - index,
    });
  }

  if (added > 0) await countChanges(tx.objectStore("settings"), added);
  await tx.done;
  changed();
  if (added > 0) void keepSafe();
  return { added, already, problems };
}

/** Save a video that's already known, from a channel. */
export async function saveVideo(video: Video) {
  const { gemini } = await getKeys();
  const tx = (await database()).transaction(
    ["videos", "jobs", "settings"],
    "readwrite",
  );
  const settings = tx.objectStore("settings");
  if (!(await tx.objectStore("videos").getKey(video.id))) {
    await tx.objectStore("videos").put({ ...video, savedAt: Date.now() });
    if (
      gemini &&
      (await settings.get(AUTOMATIC)) === true &&
      wantsTranscript(video)
    ) {
      await tx.objectStore("jobs").put(newJob(video.id));
    }
    await countChanges(settings, 1);
  }
  await tx.done;
  changed();
  void keepSafe();
}

/** Ask the browser not to clear the library when it needs room. */
async function keepSafe() {
  try {
    await navigator.storage?.persist?.();
  } catch {
    // It's only a request. The download is the real safety net.
  }
}

export async function removeVideo(id: string) {
  const tx = (await database()).transaction(
    ["videos", "transcripts", "jobs", "collections"],
    "readwrite",
  );
  await tx.objectStore("videos").delete(id);
  await tx.objectStore("transcripts").delete(id);
  await tx.objectStore("jobs").delete(id);
  const collections = tx.objectStore("collections");
  for (const one of await collections.getAll()) {
    if (one.videoIds.includes(id)) await collections.put(without(one, id));
  }
  await tx.done;
  changed(true);
}

const without = (collection: Collection, videoId: string): Collection => ({
  ...collection,
  videoIds: collection.videoIds.filter((one) => one !== videoId),
});

/** Make a collection, and put a video in it if one is given. */
export async function createCollection(name: string, videoId?: string) {
  const tx = (await database()).transaction(
    ["collections", "settings"],
    "readwrite",
  );
  const collections = tx.objectStore("collections");
  const id = crypto.randomUUID();
  await collections.put({
    id,
    name: checkName(name, await collections.getAll()),
    videoIds: videoId ? [videoId] : [],
  });
  await countChanges(tx.objectStore("settings"), 1);
  await tx.done;
  changed();
  return id;
}

export async function renameCollection(id: string, name: string) {
  const tx = (await database()).transaction("collections", "readwrite");
  const all = await tx.store.getAll();
  const collection = all.find((one) => one.id === id);
  if (collection) {
    const others = all.filter((one) => one.id !== id);
    await tx.store.put({ ...collection, name: checkName(name, others) });
  }
  await tx.done;
  changed();
}

/** Two with the same name couldn't be told apart. */
function checkName(name: string, others: Collection[]): string {
  const wanted = name.trim().replace(/\s+/g, " ").slice(0, MAX_NAME);
  if (!wanted) throw new Problem("Give the collection a name.", "empty");

  const same = others.find(
    (one) => one.name.toLowerCase() === wanted.toLowerCase(),
  );
  if (same) {
    throw new Problem(
      `You already have a collection called “${same.name}”.`,
      "taken",
    );
  }
  return wanted;
}

/** The videos in it stay in the library. */
export async function deleteCollection(id: string) {
  await (await database()).delete("collections", id);
  changed();
}

/** Put a video in a collection, or take it out. */
export async function setInCollection(
  id: string,
  videoId: string,
  isIn: boolean,
) {
  const tx = (await database()).transaction("collections", "readwrite");
  const collection = await tx.store.get(id);
  if (collection && collection.videoIds.includes(videoId) !== isIn) {
    await tx.store.put(
      isIn
        ? { ...collection, videoIds: [...collection.videoIds, videoId] }
        : without(collection, videoId),
    );
  }
  await tx.done;
  changed();
}

/** Whether new videos get a transcript without asking for it. */
export async function getAutomatic(): Promise<boolean> {
  return (await (await database()).get("settings", AUTOMATIC)) === true;
}

/** Only for videos added from now on. */
export async function setAutomatic(on: boolean) {
  await (await database()).put("settings", on, AUTOMATIC);
  changed();
}

/** How Hindi is written in transcripts. */
export async function getHindiLetters(): Promise<HindiLetters> {
  const chosen = await (await database()).get("settings", HINDI_LETTERS);
  return chosen === "hindi" ? "hindi" : "english";
}

/** Only for what's written down from now on. */
export async function setHindiLetters(letters: HindiLetters) {
  await (await database()).put("settings", letters, HINDI_LETTERS);
  changed();
}

/** Update what's known about videos before it gets too old, or add to it. */
export async function refreshOldVideos() {
  const db = await database();
  const old = (await db.getAll("videos")).filter(
    ({ checkedAt, titleOnly }) =>
      titleOnly || checkedAt < Date.now() - REFRESH_AFTER,
  );
  const { youtube } = await getKeys();
  if (old.length === 0 || !youtube) return;

  const found = await fetchVideos(
    youtube,
    old.map(({ id }) => id),
  );
  const tx = db.transaction("videos", "readwrite");
  for (const { id } of old) {
    // It may have been removed in the meantime.
    const current = await tx.store.get(id);
    if (!current) continue;
    const fresh = found.get(id);
    await tx.store.put(
      fresh
        ? { ...fresh, savedAt: current.savedAt }
        : { ...current, available: false, checkedAt: Date.now() },
    );
  }
  await tx.done;
  changed();
}

/** Add or replace a transcript with one that was pasted. */
export async function saveTranscript(videoId: string, text: string) {
  const passages = parseTranscript(text);
  if (passages.length === 0) {
    throw new Problem("There are no words in that transcript.", "empty");
  }
  await storeTranscript({ videoId, byAi: false, passages });
}

/** Also takes the video off the waiting list. */
export async function storeTranscript(transcript: Transcript) {
  const tx = (await database()).transaction(
    ["transcripts", "jobs", "settings"],
    "readwrite",
  );
  await tx.objectStore("transcripts").put(transcript);
  await tx.objectStore("jobs").delete(transcript.videoId);
  await countChanges(tx.objectStore("settings"), 1);
  await tx.done;
  changed(true);
}

export async function deleteTranscript(videoId: string) {
  await (await database()).delete("transcripts", videoId);
  changed(true);
}

/** How much isn't in the last download of the library yet. */
async function countChanges(
  settings: {
    get(key: string): Promise<unknown>;
    put?(value: unknown, key: string): Promise<unknown>;
  },
  by: number,
) {
  const known = Number((await settings.get("changes")) ?? 0);
  await settings.put?.(known + by, "changes");
}

export async function markDownloaded() {
  const tx = (await database()).transaction("settings", "readwrite");
  await tx.store.put(0, "changes");
  await tx.store.put(Date.now(), "downloadedAt");
  await tx.done;
  changed();
}

const newJob = (videoId: string): Job => ({
  videoId,
  lines: [],
  doneSeconds: 0,
  attempts: 0,
  resumeAt: null,
  failed: false,
  problem: null,
  busyUntil: null,
});

/** Lyrics are of little use for searching, and would use up the limit. */
const wantsTranscript = (video: Video) =>
  canTranscribe(video) && !video.isMusic;

export const canTranscribe = (video: Video) =>
  video.available && (!!video.durationSeconds || !!video.titleOnly);

/** Put a video on the waiting list, or give one that's stuck another try. */
export async function requestTranscript(videoId: string) {
  const tx = (await database()).transaction("jobs", "readwrite");
  const job = await tx.store.get(videoId);
  await tx.store.put({
    ...(job ?? newJob(videoId)),
    attempts: 0,
    resumeAt: null,
    failed: false,
    problem: null,
  });
  await tx.done;
  changed();
}

/**
 * Put every video without a transcript on the list, and stop waiting.
 *
 * Leaves out music: lyrics are of little use for searching and asking, and
 * would use up the limit. Also those given up on before.
 */
export async function requestAllTranscripts() {
  const tx = (await database()).transaction(
    ["videos", "transcripts", "jobs"],
    "readwrite",
  );
  const jobs = tx.objectStore("jobs");
  const done = new Set(await tx.objectStore("transcripts").getAllKeys());
  const waiting = new Map(
    (await jobs.getAll()).map((job) => [job.videoId, job]),
  );

  for (const video of await tx.objectStore("videos").getAll()) {
    const job = waiting.get(video.id);
    if (job) {
      if (!job.failed && job.resumeAt) {
        await jobs.put({ ...job, resumeAt: null, problem: null });
      }
    } else if (canTranscribe(video) && !video.isMusic && !done.has(video.id)) {
      await jobs.put(newJob(video.id));
    }
  }
  await tx.done;
  changed();
}

export async function stopTranscript(videoId: string) {
  await (await database()).delete("jobs", videoId);
  changed();
}

export async function stopAllTranscripts() {
  const tx = (await database()).transaction("jobs", "readwrite");
  for (const job of await tx.store.getAll()) {
    if (!job.failed) await tx.store.delete(job.videoId);
  }
  await tx.done;
  changed();
}

/** Check a key and use it from now on. */
export async function saveKey(name: KeyName, value: string) {
  const key = value.trim();
  if (!/^[!-~]{8,500}$/.test(key)) {
    throw new Problem(
      "That doesn't look like a key. Copy it again.",
      "bad_key",
    );
  }
  if (name === "gemini") await checkGeminiKey(key);
  else if (name === "groq") await checkGroqKey(key);
  else await checkYouTubeKey(key);

  const tx = (await database()).transaction(["settings", "jobs"], "readwrite");
  const settings = tx.objectStore("settings");
  await settings.put(
    { ...((await settings.get("keys")) as object), [name]: key },
    "keys",
  );
  if (name === "gemini") {
    // What waited for the old key's limit, or for a right one, can go on.
    const jobs = tx.objectStore("jobs");
    for (const job of await jobs.getAll()) {
      if (!job.failed && job.resumeAt) {
        await jobs.put({ ...job, resumeAt: null, problem: null });
      }
    }
  }
  await tx.done;
  changed();
  if (name === "youtube") {
    // The key is saved, whether or not this works.
    refreshOldVideos().catch((error) => console.warn(error));
    checkChannels().catch((error) => console.warn(error));
  }
}

/** Delete the whole library, the keys and every choice made. */
export async function deleteEverything() {
  const db = await database();
  const stores = [...db.objectStoreNames];
  const tx = db.transaction(stores, "readwrite");
  await Promise.all(stores.map((name) => tx.objectStore(name).clear()));
  await tx.done;
  changed(true);
}

async function checkYouTubeKey(key: string) {
  try {
    await fetchVideos(key, [KNOWN_VIDEO]);
  } catch (error) {
    // The key works, just not until tomorrow.
    if (!(error instanceof Problem) || error.reason !== "day_limit") {
      throw error;
    }
  }
}

export async function removeKey(name: KeyName) {
  const tx = (await database()).transaction("settings", "readwrite");
  const keys = { ...((await tx.store.get("keys")) as object) };
  delete (keys as Record<string, string>)[name];
  await tx.store.put(keys, "keys");
  await tx.done;
  changed();
}
