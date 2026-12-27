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

export type KeyName = "youtube" | "gemini" | "groq";
export type Keys = Partial<Record<KeyName, string>>;

interface Schema extends DBSchema {
  videos: { key: string; value: Video };
  transcripts: { key: string; value: Transcript };
  jobs: { key: string; value: Job };
  settings: { key: string; value: unknown };
}

let opened: Promise<IDBPDatabase<Schema>> | undefined;

export function database() {
  opened ??= openDB<Schema>("ctrlvid", 1, {
    upgrade(db) {
      db.createObjectStore("videos", { keyPath: "id" });
      db.createObjectStore("transcripts", { keyPath: "videoId" });
      db.createObjectStore("jobs", { keyPath: "videoId" });
      db.createObjectStore("settings");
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
