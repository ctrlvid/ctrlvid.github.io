"use client";

import Link from "next/link";
import { useId, useState, useTransition } from "react";

import { CollectionSelect } from "@/components/collection-select";
import { WithLibrary } from "@/components/with-library";
import { link } from "@/lib/address";
import { services, writer } from "@/lib/ai";
import {
  type Answer,
  answerQuestion,
  type AskIn,
  type Source as AnswerSource,
} from "@/lib/ask";
import { getKeys } from "@/lib/db";
import { formatDuration, watchUrl } from "@/lib/format";
import { attempt } from "@/lib/problem";
import { type Library, useTranscripts } from "@/lib/store";

const CHOICES: { value: AskIn; name: string; hint: string }[] = [
  {
    value: "transcripts",
    name: "Transcripts",
    hint: "What’s said in your videos, with links to the moments.",
  },
  {
    value: "descriptions",
    name: "Titles and descriptions",
    hint: "What your videos are about. Works for every video.",
  },
];

export const AskView = () => (
  <WithLibrary>
    {(library) =>
      library.keys.gemini || library.keys.groq ? (
        <Ask library={library} />
      ) : (
        <SetUp />
      )
    }
  </WithLibrary>
);

type Asked = { question: string; where: AskIn; answer: Answer };

function Ask({
  library: { videos: all, collections, keys },
}: {
  library: Library;
}) {
  const id = useId();
  const [chosen, setChosen] = useState("");
  const collection = collections.find((one) => one.id === chosen);
  const videos = collection
    ? all.filter((one) => one.collectionIds.includes(collection.id))
    : all;
  const transcripts = useTranscripts();
  const hasTranscripts = videos.some((video) => video.hasTranscript);
  const [question, setQuestion] = useState("");
  const [where, setWhere] = useState<AskIn>(
    hasTranscripts ? "transcripts" : "descriptions",
  );
  const [asked, setAsked] = useState<Asked>();
  const [error, setError] = useState<string>();
  const [pending, startTransition] = useTransition();
  const names = [
    ...new Set(
      services({
        groq: keys.groq ? "set" : undefined,
        gemini: keys.gemini ? "set" : undefined,
      }).map(({ name }) => name),
    ),
  ];

  function ask() {
    const wanted = question.trim();
    if (pending || !wanted || !transcripts) return;
    startTransition(async () => {
      setAsked(undefined);
      setError(
        await attempt(async () => {
          const answer = await answerQuestion(
            wanted,
            where,
            videos,
            transcripts.filter(({ videoId }) =>
              videos.some((video) => video.id === videoId),
            ),
            writer(await getKeys()),
          );
          setAsked({ question: wanted, where, answer });
        }),
      );
    });
  }

  return (
    <>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          ask();
        }}
      >
        <label htmlFor={id} className="text-sm font-medium">
          Ask about your videos
        </label>
        <div className="mt-1.5 flex gap-3">
          <input
            id={id}
            value={question}
            onChange={(event) => setQuestion(event.target.value)}
            required
            maxLength={500}
            autoComplete="off"
            placeholder="What did they say about saving money?"
            className="w-full min-w-0 flex-1 rounded-md border border-line bg-panel px-3 py-2.5 text-base placeholder:text-muted"
          />
          <button
            aria-disabled={pending}
            className="rounded-md bg-accent px-5 py-2.5 font-medium text-on-accent aria-disabled:opacity-60"
          >
            Ask
          </button>
        </div>
        <fieldset className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-1 text-sm">
          <legend className="sr-only">Where to look</legend>
          {CHOICES.map(({ value, name }) => (
            <label key={value} className="flex items-center gap-2 py-1">
              <input
                type="radio"
                name={`${id}-where`}
                checked={where === value}
                onChange={() => setWhere(value)}
                className="accent-accent"
              />
              {name}
            </label>
          ))}
          <CollectionSelect
            collections={collections}
            value={collection?.id ?? ""}
            onChange={setChosen}
          />
        </fieldset>
      </form>
      <p className="mt-1 text-sm text-muted">
        {where === "transcripts" && !hasTranscripts
          ? `${collection ? "This collection has" : "You have"} no transcripts yet. Get them on the Videos page.`
          : CHOICES.find(({ value }) => value === where)?.hint}
      </p>
      <div role="status" className="mt-8 max-w-3xl">
        {pending ? (
          <p className="text-muted">Looking through your videos…</p>
        ) : error ? (
          <p className="text-danger">{error}</p>
        ) : (
          asked && <Answered {...asked} />
        )}
      </div>
      <p className="mt-10 max-w-3xl border-t border-line pt-4 text-sm text-muted">
        Your question, and the parts of your videos’ text that match it, are
        sent to {names.join(", or if that has no room, to ")}.
      </p>
    </>
  );
}

function Answered({ question, where, answer: { parts, sources } }: Asked) {
  if (parts.length === 0) {
    return (
      <p>
        {where === "transcripts"
          ? "Your transcripts don’t seem to answer that. Try asking in other words, look in titles and descriptions, or "
          : "Your videos’ titles and descriptions don’t seem to answer that. Try asking in other words, look in transcripts, or "}
        <Link
          href={link("/search/", { q: question.slice(0, 200) })}
          className="underline"
        >
          search for it
        </Link>
        .
      </p>
    );
  }

  return (
    <>
      <h1 className="text-xl font-semibold tracking-tight break-words">
        {question}
      </h1>
      <p className="mt-3 leading-relaxed break-words whitespace-pre-line">
        {parts.map((part, index) => (
          <span key={index}>
            {part.text}
            {part.sources.map((number) => (
              <a
                key={number}
                href={sourceUrl(sources[number - 1])}
                target="_blank"
                rel="noreferrer"
                aria-label={`Source ${number}: ${sources[number - 1].video.title}`}
                className="mx-0.5 rounded bg-panel px-1.5 py-0.5 text-xs text-accent tabular-nums hover:underline"
              >
                {number}
              </a>
            ))}
          </span>
        ))}
      </p>
      <h2 className="mt-8 font-semibold">Where this comes from</h2>
      <ol className="mt-3 space-y-4">
        {sources.map((source, index) => (
          <li key={index} className="flex gap-3 text-sm">
            <span className="w-5 shrink-0 text-right text-muted tabular-nums">
              {index + 1}
            </span>
            <Source source={source} />
          </li>
        ))}
      </ol>
      <p className="mt-8 text-sm text-muted">
        Written by AI, which can get things wrong. Check the videos above
        before relying on it.
      </p>
    </>
  );
}

const sourceUrl = ({ video, start }: AnswerSource) => watchUrl(video.id, start);

function Source({ source }: { source: AnswerSource }) {
  const { video, start, spoken, text } = source;

  return (
    <div className="min-w-0 break-words">
      <a
        href={sourceUrl(source)}
        target="_blank"
        rel="noreferrer"
        className="font-medium hover:underline"
      >
        {video.title}
        {start !== null && (
          <span className="text-accent"> at {formatDuration(start)}</span>
        )}
      </a>
      <p className="text-muted">{video.channelTitle}</p>
      {text && (
        <p className="mt-1">
          {spoken ? `“${text}”` : `In description: ${text}`}
        </p>
      )}
      {spoken && (
        <Link
          href={link("/transcript/", {
            v: video.id,
            ...(start !== null && { at: String(start) }),
          })}
          aria-label={`Transcript of ${video.title}`}
          className="mt-1 inline-block rounded text-muted hover:text-ink hover:underline"
        >
          Transcript
        </Link>
      )}
    </div>
  );
}

const SetUp = () => (
  <div className="max-w-2xl">
    <h1 className="text-2xl font-semibold tracking-tight">
      Ask questions about your videos
    </h1>
    <p className="mt-2 text-muted">
      Get a short answer, with links to the moments it comes from. An online AI
      service writes it, so you need a free Gemini key for this, also when
      asking about titles and descriptions. Searching needs no key.
    </p>
    <Link
      href="/settings/"
      className="mt-6 inline-block rounded-md bg-accent px-4 py-2 font-medium text-on-accent"
    >
      Add a key
    </Link>
    <p className="mt-6 text-sm text-muted">
      Your questions, and the parts of your transcripts and descriptions that
      match them, will be sent to that service.
    </p>
  </div>
);
