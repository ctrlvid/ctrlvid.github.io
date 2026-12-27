"use client";

import { useMemo, useState } from "react";

import { Highlight } from "@/components/highlight";
import { MomentLine } from "@/components/moment-line";
import { exampleTranscripts, exampleVideos } from "@/lib/example";
import { formatDuration } from "@/lib/format";
import { type Hit, search } from "@/lib/search";

const SUGGESTIONS = ["coffee", "habit", "salt", "falling asleep"];

/** The app's own search, on a small made-up library. */
export function TrySearch() {
  const [query, setQuery] = useState(SUGGESTIONS[0]);
  const { hits, terms } = useMemo(
    () => search(query, exampleVideos, exampleTranscripts),
    [query],
  );

  return (
    <div className="rounded-xl border border-line bg-panel p-5 sm:p-7">
      <label htmlFor="try" className="font-medium">
        Try it: search what was said in three videos
      </label>
      <input
        id="try"
        type="search"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        maxLength={200}
        autoComplete="off"
        className="mt-2 block w-full rounded-md border border-line bg-page px-3 py-2.5 text-lg"
      />
      <div className="mt-3 flex flex-wrap gap-2 text-sm">
        {SUGGESTIONS.map((word) => (
          <button
            key={word}
            type="button"
            aria-pressed={query === word}
            onClick={() => setQuery(word)}
            className="rounded-full border border-line px-3 py-1 text-muted hover:text-ink aria-pressed:border-accent aria-pressed:text-ink"
          >
            {word}
          </button>
        ))}
      </div>
      {/* Tall enough for all three, so the page doesn't jump while typing. */}
      <ul className="mt-6 min-h-[31rem] space-y-6 sm:min-h-[23rem]">
        {hits.map((hit) => (
          <Found
            // Back to the best moment for every search.
            key={`${hit.video.id} ${terms.join(" ")}`}
            hit={hit}
            terms={terms}
          />
        ))}
        {hits.length === 0 && (
          <li className="text-muted">
            {terms.length > 0
              ? `Nobody says “${query.trim()}” in these. Try “coffee”.`
              : "Type a word you’d like to find."}
          </li>
        )}
      </ul>
      <p className="mt-4 text-sm text-muted">
        These videos are made up for the demo.
      </p>
    </div>
  );
}

function Found({ hit, terms }: { hit: Hit; terms: string[] }) {
  const { video, spoken, times } = hit;
  const [moment, setMoment] = useState(spoken?.start ?? null);
  const said = exampleTranscripts
    .find(({ videoId }) => videoId === video.id)
    ?.passages.find(({ start }) => start === moment);

  return (
    <li>
      <h3 className="font-medium">
        <Highlight text={video.title} terms={terms} />
      </h3>
      <p className="text-sm text-muted">
        {video.channelTitle} · {formatDuration(video.durationSeconds ?? 0)}
      </p>
      {times.length > 0 && (
        <MomentLine
          times={times}
          duration={video.durationSeconds ?? 1}
          current={moment}
          onPick={setMoment}
        />
      )}
      {said && moment !== null && (
        <p className="leading-relaxed">
          <span className="text-accent tabular-nums">
            {formatDuration(moment)}
          </span>{" "}
          <Highlight text={said.text} terms={terms} />
        </p>
      )}
    </li>
  );
}
