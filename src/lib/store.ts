"use client";

/** Lets pages show the library, and keeps them up to date. */

import { useSyncExternalStore } from "react";

import {
  type Channel,
  database,
  getKeys,
  type HindiLetters,
  type Job,
  type KeyName,
  onChange,
  onWaiting,
  type Transcript,
  type Video,
} from "./db";
import { canTranscribe, getAutomatic, getHindiLetters } from "./library";
import { explain } from "./problem";
import { NAME } from "./site";

export type JobView = {
  state: "waiting" | "working" | "paused" | "failed";
  doneSeconds: number;
  resumeAt: number | null;
  problem: string | null;
};

export type SavedVideo = Video & {
  hasTranscript: boolean;
  /** Set while waiting for a transcript, or if that failed. */
  job: JobView | null;
  /** The collections it's in. */
  collectionIds: string[];
};

export type CollectionView = {
  id: string;
  name: string;
  /** How many videos it has. */
  size: number;
  thumbnailUrl: string | null;
};

export type Library = {
  /** Newest additions first. */
  videos: SavedVideo[];
  /** By name. */
  collections: CollectionView[];
  /** The channels followed, by name. */
  channels: Channel[];
  /** Which keys there are. */
  keys: Record<KeyName, boolean>;
  /** Whether new videos get a transcript without asking for it. */
  automatic: boolean;
  /** How Hindi is written in transcripts. */
  hindiLetters: HindiLetters;
  /** Videos that could get a transcript and aren't waiting for one. */
  missing: number;
  /** How much isn't in the last download yet. */
  changes: number;
  downloadedAt: number | null;
};

type State = { library?: Library; problem?: string };

let state: State = {};
let loading = false;
let again = false;
const listeners = new Set<() => void>();

/** Opening a library normally takes a fraction of a second. */
const SLOW = 5000;

/** Say why nothing is shown yet. The library replaces this once it's open. */
function waitForOthers() {
  if (state.library) return;
  state = {
    problem: `Your library can't open yet, because another tab is still using it. Close all other tabs and windows with ${NAME}, then reload this page. Your videos are safe.`,
  };
  listeners.forEach((tell) => tell());
}

async function load() {
  // Changes can come faster than they're read.
  if (loading) {
    again = true;
    return;
  }
  loading = true;
  // Some browsers never say what they're waiting for.
  const slow = setTimeout(waitForOthers, SLOW);
  do {
    again = false;
    try {
      state = { library: await read() };
    } catch (error) {
      state = {
        problem:
          error instanceof DOMException && error.name === "VersionError"
            ? "This page is from before an update. Reload it to go on."
            : typeof indexedDB === "undefined" || error instanceof DOMException
            ? "This browser doesn't let CtrlVid keep a library. Private windows often don't: try a normal one."
            : explain(error),
      };
    }
    listeners.forEach((tell) => tell());
  } while (again);
  clearTimeout(slow);
  loading = false;
}

async function read(): Promise<Library> {
  const db = await database();
  const [
    videos,
    done,
    jobs,
    collections,
    channels,
    keys,
    automatic,
    hindiLetters,
    changes,
    downloadedAt,
  ] = await Promise.all([
    db.getAll("videos"),
    db.getAllKeys("transcripts"),
    db.getAll("jobs"),
    db.getAll("collections"),
    db.getAll("channels"),
    getKeys(),
    getAutomatic(),
    getHindiLetters(),
    db.get("settings", "changes"),
    db.get("settings", "downloadedAt"),
  ]);
  const hasTranscript = new Set(done);
  const waiting = new Map(jobs.map((job) => [job.videoId, job]));
  const saved = videos
    .map((video) => {
      const job = waiting.get(video.id);
      return {
        ...video,
        hasTranscript: hasTranscript.has(video.id),
        job: job ? view(job) : null,
        collectionIds: collections
          .filter(({ videoIds }) => videoIds.includes(video.id))
          .map(({ id }) => id),
      };
    })
    .sort((a, b) => b.savedAt - a.savedAt);

  return {
    videos: saved,
    collections: collections
      .map(({ id, name }) => {
        const inside = saved.filter((one) => one.collectionIds.includes(id));
        return {
          id,
          name,
          size: inside.length,
          thumbnailUrl:
            inside.find((one) => one.thumbnailUrl)?.thumbnailUrl ?? null,
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name)),
    channels: channels.sort((a, b) => a.title.localeCompare(b.title)),
    automatic,
    hindiLetters,
    keys: {
      youtube: !!keys.youtube,
      gemini: !!keys.gemini,
      groq: !!keys.groq,
    },
    missing: saved.filter(
      (video) =>
        canTranscribe(video) &&
        !video.isMusic &&
        !video.hasTranscript &&
        !video.job,
    ).length,
    changes: Number(changes ?? 0),
    downloadedAt: (downloadedAt as number | undefined) ?? null,
  };
}

function view(job: Job): JobView {
  const now = Date.now();
  const { doneSeconds, resumeAt, problem } = job;
  return {
    state: job.failed
      ? "failed"
      : job.busyUntil && job.busyUntil > now
        ? "working"
        : resumeAt && resumeAt > now
          ? "paused"
          : "waiting",
    doneSeconds,
    resumeAt,
    problem,
  };
}

let watching = false;

function subscribe(listener: () => void) {
  if (!watching) {
    watching = true;
    onWaiting(waitForOthers);
    onChange(() => void load());
    void load();
  }
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

const nothing: State = {};

/** The library, or neither while it's being opened. */
export const useLibrary = () =>
  useSyncExternalStore(
    subscribe,
    () => state,
    () => nothing,
  );

let transcripts: Transcript[] | undefined;
let watchingTranscripts = false;
const transcriptListeners = new Set<() => void>();

async function loadTranscripts() {
  try {
    transcripts = await (await database()).getAll("transcripts");
  } catch (error) {
    // useLibrary() says what's wrong.
    console.error(error);
    return;
  }
  transcriptListeners.forEach((tell) => tell());
}

function subscribeToTranscripts(listener: () => void) {
  if (!watchingTranscripts) {
    watchingTranscripts = true;
    onChange((changed) => {
      if (changed) void loadTranscripts();
    });
    void loadTranscripts();
  }
  transcriptListeners.add(listener);
  return () => void transcriptListeners.delete(listener);
}

/** Every transcript. Kept in memory from then on, as a search needs all. */
export const useTranscripts = () =>
  useSyncExternalStore(
    subscribeToTranscripts,
    () => transcripts,
    () => undefined,
  );
