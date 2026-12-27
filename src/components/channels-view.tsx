"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useId, useState, useTransition } from "react";

import { ActionButton } from "@/components/action-button";
import { CollectionPicker } from "@/components/collection-picker";
import { RemoveButton } from "@/components/remove-button";
import { VideoCard, VideoGrid } from "@/components/video-card";
import { WithLibrary } from "@/components/with-library";
import { link, useAddress } from "@/lib/address";
import {
  checkChannel,
  findChannels,
  followChannel,
  isNew,
  loadOlder,
  markSeen,
  type Search,
  unfollowChannel,
} from "@/lib/channels";
import type { Channel, Video } from "@/lib/db";
import { formatCount, formatTime, plural } from "@/lib/format";
import { saveVideo } from "@/lib/library";
import { attempt } from "@/lib/problem";
import { NAME } from "@/lib/site";
import type { Library } from "@/lib/store";
import type { FoundChannel } from "@/lib/youtube";

const PAGE_SIZE = 48;

/** All channels, or the one in the address. */
export function ChannelsView() {
  const id = useAddress().get("c");

  return (
    <WithLibrary>
      {(library) => {
        if (!id) return <All library={library} />;

        const channel = library.channels.find((one) => one.id === id);
        return channel ? (
          <One key={id} channel={channel} library={library} />
        ) : (
          <p className="py-10">
            You don’t follow that channel.{" "}
            <Link href="/channels/" className="underline">
              See all channels
            </Link>
          </p>
        );
      }}
    </WithLibrary>
  );
}

function All({ library }: { library: Library }) {
  const { channels, keys } = library;
  const [shown, setShown] = useState(PAGE_SIZE);
  const latest = channels
    .flatMap((channel) =>
      channel.videos.map((video) => ({ video, seenAt: channel.seenAt })),
    )
    .sort((a, b) =>
      (b.video.publishedAt ?? "").localeCompare(a.video.publishedAt ?? ""),
    );

  return (
    <>
      {keys.youtube ? <FindChannels followed={channels} /> : <KeyNeeded />}
      <h1 className="mt-10 text-2xl font-semibold tracking-tight">
        Your channels
      </h1>
      <p className="mt-1 text-muted">
        {channels.length === 0
          ? "You don’t follow any yet. Find one above. Its videos show up here, and you choose which ones to save."
          : `${plural(channels.length, "channel")}. New videos are looked up while ${NAME} is open.`}
      </p>
      <ul className="mt-6 divide-y divide-line border-y border-line empty:hidden">
        {channels.map((channel) => (
          <Row key={channel.id} channel={channel} />
        ))}
      </ul>
      {latest.length > 0 && (
        <>
          <h2 className="mt-12 text-xl font-semibold tracking-tight">
            Latest videos
          </h2>
          <VideoGrid>
            {latest.slice(0, shown).map(({ video, seenAt }) => (
              <ChannelVideo
                key={video.id}
                video={video}
                isNew={isNew(video, seenAt)}
                library={library}
              />
            ))}
          </VideoGrid>
          {latest.length > shown && (
            <MoreButton onClick={() => setShown(shown + PAGE_SIZE)} />
          )}
        </>
      )}
    </>
  );
}

function Row({ channel }: { channel: Channel }) {
  const { id, title, videos, seenAt, checkedAt, problem } = channel;
  const count = videos.filter((video) => isNew(video, seenAt)).length;

  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 py-4">
      <Link
        href={link("/channels/", { c: id })}
        className="group flex min-w-0 flex-1 basis-64 items-center gap-4 rounded-md"
      >
        <Picture channel={channel} />
        <span className="min-w-0">
          <span className="block truncate font-medium group-hover:underline">
            {title}
          </span>
          <span className="block text-sm text-muted">
            {count > 0 && (
              <span className="text-accent">{count} new · </span>
            )}
            {problem ? (
              <span className="text-danger">{problem}</span>
            ) : checkedAt > 0 ? (
              `Checked ${formatTime(checkedAt)}`
            ) : (
              "Not checked yet"
            )}
          </span>
        </span>
      </Link>
      <Controls channel={channel} />
    </li>
  );
}

const Picture = ({
  channel,
}: {
  channel: Pick<Channel, "thumbnailUrl">;
}) => (
  <span className="relative size-12 shrink-0 overflow-hidden rounded-full bg-panel">
    {channel.thumbnailUrl && (
      <Image
        // Google refuses these pictures when told which site asked.
        referrerPolicy="no-referrer"
        src={channel.thumbnailUrl}
        alt=""
        fill
        className="object-cover"
      />
    )}
  </span>
);

const Controls = ({ channel: { id, title } }: { channel: Channel }) => (
  <span className="-ml-1.5 flex flex-wrap items-center gap-1 text-muted">
    <ActionButton
      action={() => checkChannel(id)}
      label={`Check ${title} for new videos`}
    >
      Check now
    </ActionButton>
    <RemoveButton
      verb="Unfollow"
      title={title}
      note="Videos you saved stay."
      action={() => unfollowChannel(id)}
    />
  </span>
);

function One({ channel, library }: { channel: Channel; library: Library }) {
  const { id, title, videos, nextPage, problem } = channel;
  // What's new stays marked until the page is left.
  const [seenAt] = useState(channel.seenAt);
  const [shown, setShown] = useState(PAGE_SIZE);

  useEffect(() => {
    markSeen(id).catch((error) => console.warn(error));
  }, [id]);

  return (
    <>
      <Link
        href="/channels/"
        className="rounded text-sm text-muted hover:underline"
      >
        All channels
      </Link>
      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
        <Picture channel={channel} />
        <h1 className="min-w-0 text-2xl font-semibold tracking-tight break-words">
          {title}
        </h1>
        <Controls channel={channel} />
      </div>
      {problem && <p className="mt-2 text-sm text-danger">{problem}</p>}
      <p className="mt-2 text-muted">
        {videos.length > 0
          ? "Newest first. Save the ones you want to search and ask about."
          : "No videos yet."}
      </p>
      <VideoGrid>
        {videos.slice(0, shown).map((video) => (
          <ChannelVideo
            key={video.id}
            video={video}
            isNew={isNew(video, seenAt)}
            library={library}
          />
        ))}
      </VideoGrid>
      {videos.length > shown ? (
        <MoreButton onClick={() => setShown(shown + PAGE_SIZE)} />
      ) : (
        nextPage && (
          <p className="mt-10 text-center">
            <ActionButton
              look="outlined"
              action={async () => {
                await loadOlder(id);
                setShown(shown + PAGE_SIZE);
              }}
            >
              Show older videos
            </ActionButton>
          </p>
        )
      )}
    </>
  );
}

/** A video in a channel, which may or may not be in the library as well. */
function ChannelVideo({
  video,
  isNew,
  library,
}: {
  video: Video;
  isNew: boolean;
  library: Library;
}) {
  const saved = library.videos.find((one) => one.id === video.id);

  return (
    <VideoCard
      video={
        saved ?? {
          ...video,
          hasTranscript: false,
          job: null,
          collectionIds: [],
        }
      }
      isSaved={!!saved}
    >
      {isNew && <span className="px-1.5 text-sm text-accent">New</span>}
      {saved ? (
        <>
          <span role="status" className="px-1.5 py-1 text-sm text-accent">
            Saved
          </span>
          <CollectionPicker video={saved} collections={library.collections} />
        </>
      ) : (
        <span className="font-medium">
          <ActionButton
            action={() => saveVideo(video)}
            label={`Save ${video.title}`}
          >
            Save
          </ActionButton>
        </span>
      )}
    </VideoCard>
  );
}

const MoreButton = ({ onClick }: { onClick: () => void }) => (
  <button
    type="button"
    onClick={onClick}
    className="mx-auto mt-10 block rounded-md border border-line px-5 py-2.5 font-medium hover:bg-panel"
  >
    Show more
  </button>
);

const KeyNeeded = () => (
  <div className="flex flex-wrap items-center gap-x-4 gap-y-3 rounded-lg bg-panel px-4 py-3">
    <p className="flex-1 basis-64">
      Following channels needs a free YouTube key. Everything else works
      without it.
    </p>
    <Link
      href="/settings/"
      className="rounded-md bg-accent px-4 py-2 font-medium text-on-accent"
    >
      Add the key
    </Link>
  </div>
);

/** Finds channels by name or link, to pick the right one and follow it. */
function FindChannels({ followed }: { followed: Channel[] }) {
  const id = useId();
  const [wanted, setWanted] = useState("");
  const [error, setError] = useState<string>();
  const [result, setResult] = useState<Search>();
  const [pending, startTransition] = useTransition();

  function find() {
    if (pending) return;
    startTransition(async () => {
      setResult(undefined);
      setError(
        await attempt(async () => setResult(await findChannels(wanted))),
      );
    });
  }

  return (
    <div className="max-w-3xl">
      <form
        role="search"
        onSubmit={(event) => {
          event.preventDefault();
          find();
        }}
      >
        <label htmlFor={id} className="text-sm font-medium">
          Find a channel
        </label>
        <div className="mt-1.5 flex flex-wrap gap-2">
          <input
            id={id}
            type="search"
            value={wanted}
            onChange={(event) => setWanted(event.target.value)}
            required
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            placeholder="A name, like TED. A link or @name works too"
            className="min-w-0 flex-1 basis-60 rounded-md border border-line bg-panel px-3 py-2.5 text-base placeholder:text-muted"
          />
          <button
            aria-disabled={pending}
            className="rounded-md bg-accent px-5 py-2.5 font-medium text-on-accent aria-disabled:opacity-60"
          >
            {pending ? "Searching…" : "Search"}
          </button>
        </div>
      </form>
      <div role="status" className="mt-2 text-sm text-danger empty:hidden">
        {error ||
          result?.problems.map((problem) => (
            <p key={problem} className="break-all">
              {problem}
            </p>
          ))}
      </div>
      {result && (
        <section aria-label="Channels found" className="mt-5">
          <div className="flex items-center justify-between gap-4">
            <h2 className="font-semibold">
              {result.channels.length > 0
                ? "Channels found"
                : "No channels found"}
            </h2>
            <button
              type="button"
              onClick={() => {
                setResult(undefined);
                setWanted("");
              }}
              className="rounded px-1.5 py-1 text-sm text-muted hover:underline"
            >
              Close
            </button>
          </div>
          {result.channels.length === 0 && (
            <p className="mt-1 text-muted">
              Try another spelling, or paste the channel’s link.
            </p>
          )}
          <ul className="mt-2 divide-y divide-line border-y border-line empty:hidden">
            {result.channels.map((channel) => (
              <FoundRow
                key={channel.id}
                channel={channel}
                isFollowed={followed.some((one) => one.id === channel.id)}
              />
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function FoundRow({
  channel,
  isFollowed,
}: {
  channel: FoundChannel;
  isFollowed: boolean;
}) {
  const { id, title, handle, subscribers, description } = channel;
  const facts = [
    handle,
    subscribers !== null && `${formatCount(subscribers)} subscribers`,
  ].filter(Boolean);

  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3">
      <a
        href={`https://www.youtube.com/channel/${id}`}
        target="_blank"
        rel="noreferrer"
        className="group flex min-w-0 flex-1 basis-60 items-center gap-4 rounded-md"
      >
        <Picture channel={channel} />
        <span className="min-w-0">
          <span className="block truncate font-medium group-hover:underline">
            {title}
          </span>
          <span className="block truncate text-sm text-muted">
            {facts.join(" · ")}
          </span>
          {description && (
            <span className="line-clamp-1 text-sm text-muted">
              {description}
            </span>
          )}
        </span>
      </a>
      {isFollowed ? (
        <span role="status" className="px-4 py-2 text-sm text-accent">
          Following
        </span>
      ) : (
        <ActionButton
          look="outlined"
          action={() => followChannel(channel)}
          label={`Follow ${title}`}
        >
          Follow
        </ActionButton>
      )}
    </li>
  );
}
