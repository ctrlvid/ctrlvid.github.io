"use client";

import Link from "next/link";
import {
  useDeferredValue,
  useEffect,
  useId,
  useRef,
  useState,
  useTransition,
} from "react";

import { Highlight } from "@/components/highlight";
import { MomentLine } from "@/components/moment-line";
import { RemoveButton } from "@/components/remove-button";
import { TranscriptControls } from "@/components/transcript-status";
import { WithLibrary } from "@/components/with-library";
import { useAddress } from "@/lib/address";
import type { Transcript } from "@/lib/db";
import { formatDuration, plural, watchUrl } from "@/lib/format";
import { canTranscribe, deleteTranscript, saveTranscript } from "@/lib/library";
import { attempt } from "@/lib/problem";
import { type Library, type SavedVideo, useTranscripts } from "@/lib/store";
import { matcher, splitTerms } from "@/lib/words";

/** A 3-hour video needs about 200 KB. */
const MAX_BYTES = 5_000_000;

export function TranscriptView() {
  const params = useAddress();
  const id = params.get("v") ?? "";

  return (
    <WithLibrary>
      {(library) => {
        const video = library.videos.find((one) => one.id === id);
        return video ? (
          <VideoTranscript
            // Starts afresh for another video, or another moment.
            key={params.toString()}
            video={video}
            library={library}
            find={params.get("find")?.slice(0, 200) ?? ""}
            at={params.get("at")}
          />
        ) : (
          <p className="py-10">
            That video isn’t in your library.{" "}
            <Link href="/videos/" className="underline">
              Go to your videos
            </Link>
          </p>
        );
      }}
    </WithLibrary>
  );
}

function VideoTranscript({
  video,
  library,
  find,
  at,
}: {
  video: SavedVideo;
  library: Library;
  find: string;
  at: string | null;
}) {
  const transcript = useTranscripts()?.find(
    ({ videoId }) => videoId === video.id,
  );
  const automatic = library.keys.gemini && canTranscribe(video);
  const [replacing, setReplacing] = useState(false);
  const waiting = video.job !== null;

  return (
    <>
      <h1 className="mt-4 max-w-3xl text-2xl font-semibold tracking-tight break-words">
        {video.title}
      </h1>
      <p className="mt-1 text-muted">
        {video.channelTitle} ·{" "}
        <a
          href={watchUrl(video.id)}
          target="_blank"
          rel="noreferrer"
          className="text-ink underline"
        >
          Watch on YouTube
        </a>
      </p>
      <div className="mt-6">
        {(!video.hasTranscript || replacing || waiting) && automatic && (
          <TranscriptControls video={video} />
        )}
        {!video.hasTranscript || replacing ? (
          <>
            {automatic ? (
              <details className="mt-6">
                <summary className="w-fit cursor-pointer text-sm text-muted hover:text-ink">
                  Or paste one yourself
                </summary>
                <div className="mt-3">
                  <PasteForm
                    videoId={video.id}
                    onSaved={() => setReplacing(false)}
                  />
                </div>
              </details>
            ) : (
              <PasteForm
                videoId={video.id}
                onSaved={() => setReplacing(false)}
              />
            )}
            {!library.keys.gemini && (
              <p className="mt-4 text-sm text-muted">
                To have it written for you, you need a free Gemini key.{" "}
                <Link href="/settings/" className="underline">
                  Add the key
                </Link>
              </p>
            )}
            {replacing && (
              <button
                type="button"
                onClick={() => setReplacing(false)}
                className="mt-3 rounded text-sm text-muted hover:text-ink"
              >
                Cancel
              </button>
            )}
          </>
        ) : (
          <div className="-ml-1.5 flex flex-wrap items-center gap-1">
            <button
              type="button"
              onClick={() => setReplacing(true)}
              className="rounded px-1.5 py-1 text-sm text-muted hover:underline"
            >
              Replace
            </button>
            <RemoveButton
              verb="Delete"
              title={`the transcript of ${video.title}`}
              note="The video stays."
              action={() => deleteTranscript(video.id)}
            />
          </div>
        )}
      </div>
      {transcript && (
        <Passages
          video={video}
          transcript={transcript}
          find={find}
          at={at === null ? null : Number(at)}
        />
      )}
    </>
  );
}

function Passages({
  video,
  transcript: { passages, byAi },
  find,
  at,
}: {
  video: SavedVideo;
  transcript: Transcript;
  find: string;
  at: number | null;
}) {
  const [query, setQuery] = useState(find);
  const [moment, setMoment] = useState(at);
  const current = useRef<HTMLLIElement>(null);
  const terms = splitTerms(useDeferredValue(query));
  const patterns = terms.map(matcher);
  // With several words, the passages that have the most of them.
  const counts = passages.map(
    ({ text }) => patterns.filter((pattern) => pattern.test(text)).length,
  );
  const most = Math.max(0, ...counts);
  const times = passages.flatMap(({ start }, index) =>
    most > 0 && counts[index] === most ? (start ?? []) : [],
  );
  const found = passages.findIndex(
    ({ start }) => start !== null && start === moment,
  );

  useEffect(() => {
    current.current?.scrollIntoView({ block: "center" });
  }, [moment]);

  return (
    <div className="max-w-3xl">
      <div className="sticky top-0 z-10 mt-3 bg-page py-3">
        <input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          maxLength={200}
          autoComplete="off"
          aria-label="Find in this transcript"
          placeholder="Find in this transcript"
          className="block w-full rounded-md border border-line bg-panel px-3 py-2 text-base placeholder:text-muted"
        />
        {terms.length > 0 && (
          <p role="status" className="mt-2 text-sm text-muted">
            {most === 0
              ? "Not said in this video, as far as the transcript knows."
              : `${plural(counts.filter((count) => count === most).length, "moment")} with ${
                  most === terms.length
                    ? terms.length > 1
                      ? "all of these words"
                      : "this word"
                    : `${most} of these ${terms.length} words`
                }`}
          </p>
        )}
        {times.length > 0 && video.durationSeconds && (
          <MomentLine
            times={times}
            duration={video.durationSeconds}
            current={moment}
            onPick={setMoment}
          />
        )}
      </div>
      {byAi && (
        <p className="text-sm text-muted">
          Written by AI. Names can be misspelled, and times a few seconds off.
        </p>
      )}
      <ol className="mt-4 space-y-3">
        {passages.map(({ start, text }, index) => (
          <li
            key={index}
            ref={index === found ? current : undefined}
            aria-current={index === found || undefined}
            className="flex gap-4 rounded-md aria-[current]:bg-panel aria-[current]:ring-8 aria-[current]:ring-panel"
          >
            {start !== null && (
              <a
                href={watchUrl(video.id, start)}
                target="_blank"
                rel="noreferrer"
                aria-label={`Watch from ${formatDuration(start)}`}
                className="w-14 shrink-0 text-right text-accent tabular-nums hover:underline"
              >
                {formatDuration(start)}
              </a>
            )}
            <p className="min-w-0 leading-relaxed break-words">
              <Highlight text={text} terms={counts[index] ? terms : []} />
            </p>
          </li>
        ))}
      </ol>
    </div>
  );
}

function PasteForm({
  videoId,
  onSaved,
}: {
  videoId: string;
  onSaved: () => void;
}) {
  const id = useId();
  const picker = useRef<HTMLInputElement>(null);
  const [text, setText] = useState("");
  const [error, setError] = useState<string>();
  const [pending, startTransition] = useTransition();

  async function readFile(file: File) {
    if (file.size > MAX_BYTES) {
      setError("That file is too big to be a transcript.");
      return;
    }
    try {
      const bytes = await file.arrayBuffer();
      setText(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
      setError(undefined);
    } catch {
      setError("That file isn’t plain text. Try an .srt, .vtt or .txt file.");
    }
  }

  function save() {
    if (pending) return;
    startTransition(async () => {
      const problem = await attempt(() => saveTranscript(videoId, text));
      setError(problem);
      if (!problem) onSaved();
    });
  }

  return (
    <form
      className="max-w-3xl"
      onSubmit={(event) => {
        event.preventDefault();
        save();
      }}
    >
      <label htmlFor={id} className="text-sm font-medium">
        Add a transcript
      </label>
      <p id={`${id}-help`} className="mt-0.5 text-sm text-muted">
        On YouTube, open the video’s description, choose “Show transcript”,
        copy all of it and paste it here. Subtitle files (.srt, .vtt, .sbv) and
        plain text work too.
      </p>
      <textarea
        id={id}
        rows={8}
        value={text}
        onChange={(event) => setText(event.target.value)}
        aria-describedby={`${id}-help`}
        placeholder={"0:00\nWelcome back\n0:04\nToday we’re cooking…"}
        className="mt-2 w-full rounded-md border border-line bg-panel px-3 py-2.5 text-base placeholder:text-muted"
      />
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <button
          aria-disabled={pending}
          className="rounded-md bg-accent px-5 py-2 font-medium text-on-accent aria-disabled:opacity-60"
        >
          Save transcript
        </button>
        <button
          type="button"
          onClick={() => picker.current?.click()}
          className="rounded-md border border-line px-4 py-2 font-medium hover:bg-panel"
        >
          Choose a file
        </button>
        <input
          ref={picker}
          type="file"
          accept=".srt,.vtt,.sbv,.txt,text/plain"
          aria-label="Transcript file"
          className="hidden"
          onChange={(event) => {
            const file = event.target.files?.[0];
            // Lets the same file be chosen again after changing it.
            event.target.value = "";
            if (file) void readFile(file);
          }}
        />
      </div>
      {error && (
        <p role="alert" className="mt-2 text-sm text-danger">
          {error}
        </p>
      )}
    </form>
  );
}
