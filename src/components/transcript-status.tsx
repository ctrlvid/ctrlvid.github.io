"use client";

import Link from "next/link";

import { ActionButton } from "@/components/action-button";
import { formatTime, plural } from "@/lib/format";
import {
  requestAllTranscripts,
  requestTranscript,
  stopAllTranscripts,
  stopTranscript,
} from "@/lib/library";
import type { JobView, Library, SavedVideo } from "@/lib/store";

/** How far a video's transcript is. */
export function TranscriptStatus({
  video,
  job,
}: {
  video: SavedVideo;
  job: JobView;
}) {
  if (job.state === "failed") {
    return (
      <span className="text-danger">
        {video.hasTranscript ? "No new transcript." : "No transcript."}{" "}
        {job.problem}
      </span>
    );
  }

  const total = Math.ceil((video.durationSeconds ?? 0) / 60);
  const done = Math.floor(job.doneSeconds / 60);
  const progress =
    done > 0 && ` ${done}${total ? ` of ${total}` : ""} minutes done.`;

  if (job.state === "paused") {
    return (
      <span className="text-accent">
        Transcript on hold. {job.problem}
        {progress}
        {job.resumeAt && ` Continues ${formatTime(job.resumeAt)}.`}
      </span>
    );
  }
  return (
    <span>
      {job.state === "working"
        ? "Getting the transcript."
        : "Waiting for a transcript."}
      {progress}
    </span>
  );
}

/** Starts, shows and stops getting one video's transcript. */
export function TranscriptControls({ video }: { video: SavedVideo }) {
  const { job } = video;

  if (!job || job.state === "failed") {
    return (
      <div>
        {job && (
          <p className="mb-2 text-sm">
            <TranscriptStatus video={video} job={job} />
          </p>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <ActionButton look="main" action={() => requestTranscript(video.id)}>
            {job
              ? "Try again"
              : video.hasTranscript
                ? "Get a new transcript"
                : "Get transcript"}
          </ActionButton>
          {job && (
            <ActionButton action={() => stopTranscript(video.id)}>
              Dismiss
            </ActionButton>
          )}
        </div>
        <p className="mt-2 max-w-3xl text-sm text-muted">
          Google’s AI listens to the video and writes down what’s said, usually
          within a few minutes. Keep this page open until it’s done.
          {video.hasTranscript && " It replaces this one once it’s ready."}
        </p>
      </div>
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <p role="status">
        <TranscriptStatus video={video} job={job} />
      </p>
      {job.state === "paused" && (
        <ActionButton action={() => requestTranscript(video.id)}>
          Try now
        </ActionButton>
      )}
      <ActionButton action={() => stopTranscript(video.id)}>Stop</ActionButton>
    </div>
  );
}

/** Gets transcripts for the whole library. */
export function LibraryTranscripts({
  library: { videos, keys, missing },
}: {
  library: Library;
}) {
  const jobs = videos
    .flatMap(({ job }) => job ?? [])
    .filter(({ state }) => state !== "failed");
  const waiting = jobs.length;
  if (missing + waiting === 0) return null;

  if (!keys.gemini) {
    return (
      <p className="mt-4 rounded-lg bg-panel px-4 py-3 text-sm">
        To have transcripts written for you, you need a free Gemini key. Then
        you can search and ask about what’s said.{" "}
        <Link href="/settings/" className="underline">
          Add the key
        </Link>
      </p>
    );
  }

  const held = jobs.every(({ state }) => state === "paused") ? jobs[0] : null;

  return (
    <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg bg-panel px-4 py-3 text-sm">
      <p role="status">
        {waiting === 0
          ? `${plural(missing, "video")} without a transcript. With one, you can search and ask about what’s said.`
          : held
            ? `${plural(waiting, "transcript")} on hold. ${held.problem ?? ""}${held.resumeAt ? ` Continues ${formatTime(held.resumeAt)}, if this page is open.` : ""}`
            : `Getting transcripts, shortest videos first. ${waiting.toLocaleString("en")} to go. Keep this page open.`}
      </p>
      {missing > 0 && (
        <ActionButton look="outlined" action={requestAllTranscripts}>
          {waiting === 0
            ? "Get all transcripts"
            : `Get ${missing.toLocaleString("en")} more`}
        </ActionButton>
      )}
      {held && missing === 0 && (
        <ActionButton action={requestAllTranscripts}>Try now</ActionButton>
      )}
      {waiting > 0 && (
        <ActionButton action={stopAllTranscripts}>Stop</ActionButton>
      )}
    </div>
  );
}
