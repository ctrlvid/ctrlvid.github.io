"use client";

import { useId, useRef, useState } from "react";

import { NameForm } from "@/components/name-form";
import { createCollection, setInCollection } from "@/lib/library";
import { attempt } from "@/lib/problem";
import type { CollectionView, SavedVideo } from "@/lib/store";

/** Shows which collections a video is in, and changes that. */
export function CollectionPicker({
  video,
  collections,
}: {
  video: SavedVideo;
  collections: CollectionView[];
}) {
  const titleId = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string>();
  const names = collections
    .filter(({ id }) => video.collectionIds.includes(id))
    .map(({ name }) => name)
    .join(", ");

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setError(undefined);
          setOpen(true);
          dialog.current?.showModal();
        }}
        aria-haspopup="dialog"
        aria-label={
          names
            ? `Change collections for ${video.title}, now in ${names}`
            : `Add ${video.title} to a collection`
        }
        className="max-w-full truncate rounded px-1.5 py-1 text-sm text-muted hover:text-ink hover:underline"
      >
        {names ? `In ${names}` : "Add to collection"}
      </button>
      <dialog
        ref={dialog}
        aria-labelledby={titleId}
        onClose={() => setOpen(false)}
        // Only what's around the dialog is outside its one child.
        onClick={(event) => {
          if (event.target === event.currentTarget) dialog.current?.close();
        }}
        className="m-auto w-[calc(100%-2.5rem)] max-w-md rounded-lg border border-line bg-page text-ink backdrop:bg-black/60"
      >
        {open && (
          <div className="p-5">
            <h2 id={titleId} className="text-lg font-semibold">
              Collections
            </h2>
            <p className="mt-0.5 line-clamp-2 text-sm text-muted">
              {video.title}
            </p>
            {collections.length > 0 && (
              <ul className="-mx-1 mt-4 max-h-64 overflow-y-auto px-1">
                {collections.map(({ id, name }) => (
                  <li key={id}>
                    <label className="flex cursor-pointer items-center gap-3 rounded py-2">
                      <input
                        type="checkbox"
                        checked={video.collectionIds.includes(id)}
                        onChange={async (event) => {
                          const isIn = event.target.checked;
                          setError(
                            await attempt(() =>
                              setInCollection(id, video.id, isIn),
                            ),
                          );
                        }}
                        className="size-4.5 shrink-0 accent-accent"
                      />
                      <span className="min-w-0 break-words">{name}</span>
                    </label>
                  </li>
                ))}
              </ul>
            )}
            {error && (
              <p role="alert" className="mt-2 text-sm text-danger">
                {error}
              </p>
            )}
            <div className="mt-4">
              <NameForm
                label="New collection"
                submitLabel="Create"
                action={(name) => createCollection(name, video.id)}
              />
            </div>
            <div className="mt-5 flex justify-end">
              <button
                type="button"
                onClick={() => dialog.current?.close()}
                className="rounded-md border border-line px-4 py-2 font-medium hover:bg-panel"
              >
                Done
              </button>
            </div>
          </div>
        )}
      </dialog>
    </>
  );
}
