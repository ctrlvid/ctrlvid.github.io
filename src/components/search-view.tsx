"use client";

import Link from "next/link";
import { useDeferredValue, useMemo, useState } from "react";

import { CollectionPicker } from "@/components/collection-picker";
import { CollectionSelect } from "@/components/collection-select";
import { VideoCard, VideoGrid } from "@/components/video-card";
import { WithLibrary } from "@/components/with-library";
import { setAddress, useAddress } from "@/lib/address";
import { plural } from "@/lib/format";
import { type Results, search, type Sort } from "@/lib/search";
import { type Library, useTranscripts } from "@/lib/store";

const SORTS: { value: Sort; label: string }[] = [
  { value: "relevance", label: "Best match" },
  { value: "newest", label: "Newest" },
  { value: "views", label: "Most viewed" },
];
const PAGE_SIZE = 48;

export const SearchView = () => (
  <WithLibrary>{(library) => <Search library={library} />}</WithLibrary>
);

function Search({ library }: { library: Library }) {
  // In the address, so that going back, or a reload, finds the same search.
  const address = useAddress();
  const query = address.get("q")?.slice(0, 200) ?? "";
  const where = library.collections.find(
    ({ id }) => id === address.get("in"),
  );
  const videos = useMemo(
    () =>
      where
        ? library.videos.filter((one) => one.collectionIds.includes(where.id))
        : library.videos,
    [library.videos, where],
  );
  const [sort, setSort] = useState<Sort>("relevance");
  const transcripts = useTranscripts();
  // Typing goes first, and the results follow as fast as they can.
  const wanted = useDeferredValue(query).trim();
  const results = useMemo(
    () =>
      wanted && transcripts
        ? search(wanted, videos, transcripts, sort)
        : null,
    [wanted, transcripts, videos, sort],
  );

  return (
    <>
      <div role="search">
        <label htmlFor="q" className="text-sm font-medium">
          Search your library
        </label>
        <input
          id="q"
          type="search"
          value={query}
          onChange={(event) =>
            setAddress({ q: event.target.value, in: where?.id ?? "" })
          }
          maxLength={200}
          autoFocus
          autoComplete="off"
          placeholder="Words from a title, or something that was said"
          className="mt-1.5 block w-full rounded-md border border-line bg-panel px-3 py-2.5 text-base placeholder:text-muted"
        />
        <div className="mt-3 flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
          <CollectionSelect
            collections={library.collections}
            value={where?.id ?? ""}
            onChange={(id) => setAddress({ q: query, in: id })}
          />
          <label className="flex items-center gap-2">
            Sort by
            <select
              value={sort}
              onChange={(event) => setSort(event.target.value as Sort)}
              className="rounded-md border border-line bg-panel px-2 py-1.5"
            >
              {SORTS.map(({ value, label }) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>
      {results ? (
        <Found
          // Back to the first ones for every search.
          key={`${wanted} ${sort} ${where?.id}`}
          query={wanted}
          where={where?.name}
          results={results}
          library={library}
        />
      ) : (
        library.videos.length === 0 && (
          <p className="mt-10 text-muted">
            There’s nothing to search yet.{" "}
            <Link href="/videos/" className="underline">
              Add some videos
            </Link>{" "}
            first.
          </p>
        )
      )}
    </>
  );
}

function Found({
  query,
  where,
  results: { terms, corrected, hits },
  library,
}: {
  query: string;
  /** The collection searched, if not everything. */
  where?: string;
  results: Results;
  library: Library;
}) {
  const [shown, setShown] = useState(PAGE_SIZE);
  const saved = new Map(library.videos.map((video) => [video.id, video]));

  return (
    <>
      <h1
        role="status"
        className="mt-10 text-2xl font-semibold tracking-tight break-words"
      >
        {hits.length === 0
          ? `No videos match “${query}”`
          : `${plural(hits.length, "video")} for “${corrected ?? query}”`}
        {where && ` in ${where}`}
      </h1>
      {hits.length === 0 && (
        <p className="mt-1 text-muted">
          Every word has to appear in the title, description, channel name or
          transcript. Try fewer or different words,{" "}
          {where && "search all videos, "}or{" "}
          <Link href="/ask/" className="underline">
            ask a question
          </Link>
          .
        </p>
      )}
      {corrected && (
        <p className="mt-1 text-muted">
          Nothing matched “{query}”, so the spelling was corrected.
        </p>
      )}
      <VideoGrid>
        {hits.slice(0, shown).map((hit) => (
          <VideoCard
            key={hit.video.id}
            video={saved.get(hit.video.id)!}
            terms={terms}
            hit={hit}
          >
            <CollectionPicker
              video={saved.get(hit.video.id)!}
              collections={library.collections}
            />
          </VideoCard>
        ))}
      </VideoGrid>
      {hits.length > shown && (
        <button
          type="button"
          onClick={() => setShown(shown + PAGE_SIZE)}
          className="mx-auto mt-10 block rounded-md border border-line px-5 py-2.5 font-medium hover:bg-panel"
        >
          Show more
        </button>
      )}
    </>
  );
}
