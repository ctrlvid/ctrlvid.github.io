"use client";

import Link from "next/link";
import { useId, useState, useTransition } from "react";

import { CollectionPicker } from "@/components/collection-picker";
import { DownloadButton } from "@/components/download-button";
import { RemoveButton } from "@/components/remove-button";
import { LibraryTranscripts } from "@/components/transcript-status";
import { VideoCard, VideoGrid } from "@/components/video-card";
import { WithLibrary } from "@/components/with-library";
import { plural } from "@/lib/format";
import { type Added, addVideos, removeVideo } from "@/lib/library";
import { attempt } from "@/lib/problem";
import type { Library } from "@/lib/store";

/** More than this at once makes a page slow. */
const PAGE_SIZE = 48;
/** Losing this much would hurt, so suggest a download. */
const MANY_CHANGES = 5;

export const VideosView = () => (
  <WithLibrary>{(library) => <Videos library={library} />}</WithLibrary>
);

function Videos({ library }: { library: Library }) {
  const [shown, setShown] = useState(PAGE_SIZE);
  const { videos, changes } = library;

  return (
    <>
      <AddVideos />
      <h1 className="mt-10 text-2xl font-semibold tracking-tight">
        Your videos
      </h1>
      <p className="mt-1 text-muted">
        {videos.length > 0 ? (
          `${plural(videos.length, "video")}, newest additions first`
        ) : (
          <>
            Nothing saved yet. Paste a YouTube link above, no key needed. If
            you have a library from another browser,{" "}
            <Link href="/settings/#library" className="underline">
              bring it here
            </Link>
            .
          </>
        )}
      </p>
      <LibraryTranscripts library={library} />
      {changes >= MANY_CHANGES && (
        <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg bg-panel px-4 py-3 text-sm">
          <p>
            Your library is only in this browser. Keep a copy, in case its data
            is ever cleared.
          </p>
          <DownloadButton />
        </div>
      )}
      <VideoGrid>
        {videos.slice(0, shown).map((video) => (
          <VideoCard key={video.id} video={video}>
            <CollectionPicker video={video} collections={library.collections} />
            <RemoveButton
              title={video.title}
              note={
                video.hasTranscript
                  ? "This also deletes its transcript."
                  : undefined
              }
              action={() => removeVideo(video.id)}
            />
          </VideoCard>
        ))}
      </VideoGrid>
      {videos.length > shown && (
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

function AddVideos() {
  const id = useId();
  const [links, setLinks] = useState("");
  const [error, setError] = useState<string>();
  const [result, setResult] = useState<Added>();
  const [pending, startTransition] = useTransition();

  function add() {
    if (pending) return;
    startTransition(async () => {
      setResult(undefined);
      setError(
        await attempt(async () => {
          setResult(await addVideos(links));
          setLinks("");
        }),
      );
    });
  }

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        add();
      }}
    >
      <label htmlFor={id} className="text-sm font-medium">
        Add videos
      </label>
      <div className="mt-1.5 flex flex-col gap-3 sm:flex-row sm:items-start">
        <textarea
          id={id}
          rows={2}
          required
          value={links}
          onChange={(event) => setLinks(event.target.value)}
          placeholder="Paste YouTube video links, one or many"
          className="min-h-16 w-full flex-1 rounded-md border border-line bg-panel px-3 py-2.5 text-base placeholder:text-muted"
        />
        <button
          aria-disabled={pending}
          className="rounded-md bg-accent px-5 py-2.5 font-medium text-on-accent aria-disabled:opacity-60"
        >
          {pending ? "Adding…" : "Add"}
        </button>
      </div>
      <div role="status" className="mt-2 text-sm">
        {error && <p className="text-danger">{error}</p>}
        {result && (
          <>
            <p className={result.added + result.already ? "" : "text-danger"}>
              {[
                result.added > 0 && `Added ${plural(result.added, "video")}.`,
                result.already > 0 &&
                  `${plural(result.already, "video")} already in your library.`,
              ]
                .filter(Boolean)
                .join(" ") || "Nothing was added."}
            </p>
            {result.problems.length > 0 && (
              <ul className="mt-1 max-h-40 overflow-y-auto text-muted">
                {result.problems.map((problem, index) => (
                  <li key={index} className="break-all">
                    {problem}
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </div>
    </form>
  );
}
