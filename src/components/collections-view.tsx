"use client";

import Image from "next/image";
import Link from "next/link";
import { useState } from "react";

import { CollectionPicker } from "@/components/collection-picker";
import { NameForm } from "@/components/name-form";
import { RemoveButton } from "@/components/remove-button";
import { VideoCard, VideoGrid } from "@/components/video-card";
import { WithLibrary } from "@/components/with-library";
import { link, setAddress, useAddress } from "@/lib/address";
import { plural } from "@/lib/format";
import {
  createCollection,
  deleteCollection,
  renameCollection,
  setInCollection,
} from "@/lib/library";
import type { CollectionView, Library } from "@/lib/store";

const PAGE_SIZE = 48;

/** All collections, or the one in the address. */
export function CollectionsView() {
  const id = useAddress().get("c");

  return (
    <WithLibrary>
      {(library) => {
        if (!id) return <All collections={library.collections} />;

        const collection = library.collections.find((one) => one.id === id);
        return collection ? (
          <One key={id} collection={collection} library={library} />
        ) : (
          <p className="py-10">
            You don’t have that collection.{" "}
            <Link href="/collections/" className="underline">
              See all collections
            </Link>
          </p>
        );
      }}
    </WithLibrary>
  );
}

function All({ collections }: { collections: CollectionView[] }) {
  return (
    <>
      <div className="max-w-lg">
        <NameForm
          label="New collection"
          submitLabel="Create"
          action={(name) => createCollection(name)}
        />
      </div>
      <h1 className="mt-10 text-2xl font-semibold tracking-tight">
        Your collections
      </h1>
      <p className="mt-1 text-muted">
        {collections.length === 0
          ? "No collections yet. Create one above, then use “Add to collection” under any video."
          : plural(collections.length, "collection")}
      </p>
      <VideoGrid>
        {collections.map(({ id, name, size, thumbnailUrl }) => (
          <li key={id}>
            <Link
              href={link("/collections/", { c: id })}
              className="group block rounded-lg"
            >
              <span className="relative block aspect-video overflow-hidden rounded-lg bg-panel">
                {thumbnailUrl && (
                  <Image
                    src={thumbnailUrl}
                    referrerPolicy="no-referrer"
                    alt=""
                    fill
                    className="object-cover"
                  />
                )}
              </span>
              <span className="mt-2.5 line-clamp-2 leading-snug font-medium break-words group-hover:underline">
                {name}
              </span>
              <span className="mt-1 block text-sm text-muted">
                {plural(size, "video")}
              </span>
            </Link>
          </li>
        ))}
      </VideoGrid>
    </>
  );
}

function One({
  collection: { id, name, size },
  library,
}: {
  collection: CollectionView;
  library: Library;
}) {
  const [shown, setShown] = useState(PAGE_SIZE);
  const videos = library.videos.filter((one) =>
    one.collectionIds.includes(id),
  );

  return (
    <>
      <Link
        href="/collections/"
        className="rounded text-sm text-muted hover:underline"
      >
        All collections
      </Link>
      <Title id={id} name={name} />
      <p className="mt-1 text-muted">
        {size === 0 ? (
          "No videos yet. Use “Add to collection” under any video to put it here."
        ) : (
          <>
            {plural(size, "video")}, newest additions first ·{" "}
            <Link
              href={link("/search/", { in: id })}
              className="text-ink underline"
            >
              Search in it
            </Link>
          </>
        )}
      </p>
      <VideoGrid>
        {videos.slice(0, shown).map((video) => (
          <VideoCard key={video.id} video={video}>
            <CollectionPicker video={video} collections={library.collections} />
            <RemoveButton
              title={`${video.title} from ${name}`}
              note="It stays in Videos."
              action={() => setInCollection(id, video.id, false)}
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

function Title({ id, name }: { id: string; name: string }) {
  const [renaming, setRenaming] = useState(false);

  if (renaming) {
    return (
      <div className="mt-3 max-w-lg">
        <h1 className="sr-only">{name}</h1>
        <NameForm
          label="Collection name"
          initialName={name}
          submitLabel="Save"
          action={(newName) => renameCollection(id, newName)}
          onSaved={() => setRenaming(false)}
          onCancel={() => setRenaming(false)}
        />
      </div>
    );
  }

  return (
    <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1">
      <h1 className="min-w-0 text-2xl font-semibold tracking-tight break-words">
        {name}
      </h1>
      <div className="-ml-1.5 flex flex-wrap items-center gap-1">
        <button
          type="button"
          onClick={() => setRenaming(true)}
          className="rounded px-1.5 py-1 text-sm text-muted hover:underline"
        >
          Rename
        </button>
        <RemoveButton
          verb="Delete"
          title={name}
          note="Its videos stay saved."
          action={async () => {
            await deleteCollection(id);
            setAddress({});
          }}
        />
      </div>
    </div>
  );
}
