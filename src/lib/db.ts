/** The library: a database inside this browser. Nothing here goes online. */

import { type DBSchema, type IDBPDatabase, openDB } from "idb";

export type Video = {
  /** YouTube's ID. */
  id: string;
  title: string;
  description: string;
  channelTitle: string;
  thumbnailUrl: string | null;
  publishedAt: string | null;
  /**
   * Set if only the title, channel and picture are known, which is all
   * YouTube gives without a key.
   */
  titleOnly?: boolean;
  /** Missing while a video is live, or if it isn't known yet. */
  durationSeconds: number | null;
  viewCount: number | null;
  /** False once YouTube no longer has it. */
  available: boolean;
  isMusic: boolean;
  savedAt: number;
  /** When these details last came from YouTube. */
  checkedAt: number;
};

export type Passage = {
  /** Missing if the transcript came without times. */
  start: number | null;
  text: string;
};

export type Transcript = {
  videoId: string;
  byAi: boolean;
  passages: Passage[];
};

/** A time, if known, and what is said from then on. */
export type Line = [number | null, string];

/** A video waiting for a transcript, and how far it is. */
export type Job = {
  videoId: string;
  lines: Line[];
  doneSeconds: number;
  attempts: number;
  /** On hold until then. */
  resumeAt: number | null;
  /** Given up on, until someone asks again. */
  failed: boolean;
  problem: string | null;
  /** Being worked on, unless this has passed. */
  busyUntil: number | null;
};

/** A group of videos. One video can be in several. */
export type Collection = {
  id: string;
  name: string;
  /** In the order they were put in. */
  videoIds: string[];
};

/** A YouTube channel someone follows. */
export type Channel = {
  /** YouTube's ID. */
  id: string;
  title: string;
  thumbnailUrl: string | null;
  /** The playlist YouTube keeps all of its videos in. */
  uploadsId: string;
  /** The latest ones, newest first. They aren't in the library. */
  videos: Video[];
  /** Where older ones go on, if there are any. */
  nextPage: string | null;
  checkedAt: number;
  /** Why the last check failed, if it did. */
  problem: string | null;
  /** When it was last looked at here. What came later is new. */
  seenAt: number;
};

/** नया फोन, or "naya phone". */
export type HindiLetters = "english" | "hindi";

export type KeyName = "youtube" | "gemini" | "groq";
export type Keys = Partial<Record<KeyName, string>>;

interface Schema extends DBSchema {
  videos: { key: string; value: Video };
  transcripts: { key: string; value: Transcript };
  jobs: { key: string; value: Job };
  settings: { key: string; value: unknown };
  collections: { key: string; value: Collection };
  channels: { key: string; value: Channel };
}

let opened: Promise<IDBPDatabase<Schema>> | undefined;
let tellWaiting: (() => void) | undefined;

/** Called if another tab keeps the library from opening. */
export function onWaiting(listener: () => void) {
  tellWaiting = listener;
}

export function database() {
  opened ??= openDB<Schema>("ctrlvid", 3, {
    // Each step adds to what the one before it made, so older libraries are
    // kept. Never change a step that people may already have: add another.
    upgrade(db, oldVersion) {
      if (oldVersion < 1) {
        db.createObjectStore("videos", { keyPath: "id" });
        db.createObjectStore("transcripts", { keyPath: "videoId" });
        db.createObjectStore("jobs", { keyPath: "videoId" });
        db.createObjectStore("settings");
      }
      if (oldVersion < 2) {
        db.createObjectStore("collections", { keyPath: "id" });
      }
      if (oldVersion < 3) {
        db.createObjectStore("channels", { keyPath: "id" });
      }
    },
    // Another tab still has it open from before an update. Goes on by itself
    // once that tab is closed.
    blocked() {
      tellWaiting?.();
    },
    // Lets another tab with a newer version of this page go ahead.
    blocking(_current, _blocked, event) {
      (event.target as IDBDatabase).close();
      opened = undefined;
    },
    terminated() {
      opened = undefined;
    },
  });
  // A failure, such as in some private windows, can be tried again.
  opened.catch(() => (opened = undefined));
  return opened;
}

/** Told whether transcripts changed, which can take long to read again. */
type Listener = (transcripts: boolean) => void;
const listeners = new Set<Listener>();
// Other tabs with CtrlVid open show the same library.
const channel =
  typeof BroadcastChannel === "undefined"
    ? undefined
    : new BroadcastChannel("ctrlvid");
if (channel) {
  channel.onmessage = ({ data }) => listeners.forEach((tell) => tell(data));
}

/** Call after every change to the library. */
export function changed(transcripts = false) {
  listeners.forEach((tell) => tell(transcripts));
  channel?.postMessage(transcripts);
}

export function onChange(listener: Listener) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

export async function getKeys(): Promise<Keys> {
  return ((await (await database()).get("settings", "keys")) ?? {}) as Keys;
}
