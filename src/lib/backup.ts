/** Saves the library as a file, and reads such a file back in. */

import {
  type Channel,
  changed,
  type Collection,
  database,
  type Passage,
  type Transcript,
  type Video,
} from "./db";
import { Problem } from "./problem";
import { VIDEO_ID } from "./youtube";

const FORMAT = "ctrlvid-library";
const VERSION = 1;

/** Everything but the keys, which are secret and easily added again. */
export async function makeBackup(): Promise<string> {
  const tx = (await database()).transaction([
    "videos",
    "transcripts",
    "collections",
    "channels",
  ]);
  const [videos, transcripts, collections, channels] = await Promise.all([
    tx.objectStore("videos").getAll(),
    tx.objectStore("transcripts").getAll(),
    tx.objectStore("collections").getAll(),
    tx.objectStore("channels").getAll(),
  ]);
  return JSON.stringify({
    format: FORMAT,
    version: VERSION,
    madeAt: new Date().toISOString(),
    videos,
    transcripts,
    collections,
    // Their videos can be looked up again.
    channels: channels.map(({ id, title, thumbnailUrl, uploadsId }) => ({
      id,
      title,
      thumbnailUrl,
      uploadsId,
    })),
  });
}

export type Restored = Record<
  "videos" | "transcripts" | "collections" | "channels",
  number
>;

/** Add what's in a file to the library. What's there already stays. */
export async function restoreBackup(text: string): Promise<Restored> {
  const { videos, transcripts, collections, channels } = readBackup(text);
  const tx = (await database()).transaction(
    ["videos", "transcripts", "jobs", "collections", "channels"],
    "readwrite",
  );
  const added = { videos: 0, transcripts: 0, collections: 0, channels: 0 };

  for (const video of videos) {
    if (await tx.objectStore("videos").getKey(video.id)) continue;
    await tx.objectStore("videos").put(video);
    added.videos++;
  }
  for (const transcript of transcripts) {
    const { videoId } = transcript;
    if (
      (await tx.objectStore("transcripts").getKey(videoId)) ||
      !(await tx.objectStore("videos").getKey(videoId))
    ) {
      continue;
    }
    await tx.objectStore("transcripts").put(transcript);
    await tx.objectStore("jobs").delete(videoId);
    added.transcripts++;
  }

  const known = new Set(await tx.objectStore("videos").getAllKeys());
  const existing = await tx.objectStore("collections").getAll();
  for (const { id, name, videoIds } of collections) {
    // One with the same name is the same to whoever made them.
    const same = existing.find(
      (one) =>
        one.id === id || one.name.toLowerCase() === name.toLowerCase(),
    );
    if (!same) added.collections++;
    const collection = same ?? { id, name, videoIds: [] };
    const all = [...collection.videoIds, ...videoIds];
    await tx.objectStore("collections").put({
      ...collection,
      videoIds: [...new Set(all)].filter((one) => known.has(one)),
    });
  }

  for (const channel of channels) {
    if (await tx.objectStore("channels").getKey(channel.id)) continue;
    await tx.objectStore("channels").put(channel);
    added.channels++;
  }

  await tx.done;
  changed(true);
  return added;
}

/** The file may have been changed, or be something else, so check it all. */
export function readBackup(text: string): {
  videos: Video[];
  transcripts: Transcript[];
  collections: Collection[];
  channels: Channel[];
} {
  let file: unknown;
  try {
    file = JSON.parse(text);
  } catch {
    throw notALibrary();
  }
  if (
    !isObject(file) ||
    file.format !== FORMAT ||
    !Array.isArray(file.videos) ||
    !Array.isArray(file.transcripts)
  ) {
    throw notALibrary();
  }
  if (typeof file.version !== "number" || file.version > VERSION) {
    throw new Problem(
      "That library was saved by a newer CtrlVid. Reload this page and try again.",
      "too_new",
    );
  }
  return {
    videos: file.videos.flatMap((item) => readVideo(item) ?? []),
    transcripts: file.transcripts.flatMap((item) => readTranscript(item) ?? []),
    // Older files have none.
    collections: Array.isArray(file.collections)
      ? file.collections.flatMap((item) => readCollection(item) ?? [])
      : [],
    channels: Array.isArray(file.channels)
      ? file.channels.flatMap((item) => readChannel(item) ?? [])
      : [],
  };
}

const notALibrary = () =>
  new Problem("That file isn't a CtrlVid library.", "not_a_library");

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const isId = (value: unknown): value is string =>
  typeof value === "string" && VIDEO_ID.test(value);
const text = (value: unknown) => (typeof value === "string" ? value : "");
const amount = (value: unknown) =>
  typeof value === "number" && Number.isFinite(value) && value >= 0
    ? value
    : null;

function readVideo(item: unknown): Video | null {
  if (!isObject(item) || !isId(item.id)) return null;
  const picture = text(item.thumbnailUrl);
  const published = text(item.publishedAt);
  return {
    id: item.id,
    title: text(item.title) || item.id,
    description: text(item.description),
    channelTitle: text(item.channelTitle),
    thumbnailUrl: picture.startsWith("https://i.ytimg.com/") ? picture : null,
    publishedAt: Number.isNaN(Date.parse(published)) ? null : published,
    ...(item.titleOnly === true && { titleOnly: true }),
    durationSeconds: amount(item.durationSeconds) || null,
    viewCount: amount(item.viewCount),
    available: item.available !== false,
    isMusic: item.isMusic === true,
    savedAt: amount(item.savedAt) ?? Date.now(),
    checkedAt: amount(item.checkedAt) ?? 0,
  };
}

function readCollection(item: unknown): Collection | null {
  if (!isObject(item) || !Array.isArray(item.videoIds)) return null;
  const id = text(item.id).slice(0, 100);
  const name = text(item.name).trim().slice(0, 120);
  return id && name ? { id, name, videoIds: item.videoIds.filter(isId) } : null;
}

function readChannel(item: unknown): Channel | null {
  if (!isObject(item)) return null;
  const id = text(item.id);
  const uploadsId = text(item.uploadsId);
  const picture = text(item.thumbnailUrl);
  if (!/^UC[\w-]{22}$/.test(id) || !/^[\w-]{10,60}$/.test(uploadsId)) {
    return null;
  }
  return {
    id,
    title: text(item.title) || id,
    thumbnailUrl:
      /^https:\/\/yt3\.(?:ggpht|googleusercontent)\.com\//.test(picture)
        ? picture
        : null,
    uploadsId,
    // Looked up as soon as there's a key.
    videos: [],
    nextPage: null,
    checkedAt: 0,
    problem: null,
    seenAt: Date.now(),
  };
}

function readTranscript(item: unknown): Transcript | null {
  if (!isObject(item) || !isId(item.videoId) || !Array.isArray(item.passages)) {
    return null;
  }
  const passages = item.passages.flatMap((passage: unknown): Passage[] =>
    isObject(passage) && text(passage.text)
      ? [{ start: amount(passage.start), text: text(passage.text) }]
      : [],
  );
  return passages.length > 0
    ? { videoId: item.videoId, byAi: item.byAi === true, passages }
    : null;
}
