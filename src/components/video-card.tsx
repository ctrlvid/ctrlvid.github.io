import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";

import { Highlight } from "@/components/highlight";
import { MomentLine } from "@/components/moment-line";
import { TranscriptStatus } from "@/components/transcript-status";
import { link } from "@/lib/address";
import {
  formatDate,
  formatDuration,
  formatViews,
  watchUrl,
} from "@/lib/format";
import type { Hit } from "@/lib/search";
import type { SavedVideo } from "@/lib/store";

export function VideoGrid({ children }: { children: ReactNode }) {
  return (
    <ul className="mt-6 grid gap-x-5 gap-y-8 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
      {children}
    </ul>
  );
}

export function VideoCard({
  video,
  terms = [],
  hit,
  isSaved = true,
  children,
}: {
  video: SavedVideo;
  /** Words to highlight. */
  terms?: string[];
  /** Where those were found. */
  hit?: Hit;
  /** False if it's only in a channel, so there's no transcript to open. */
  isSaved?: boolean;
  /** Controls shown under the card. */
  children?: ReactNode;
}) {
  const facts = [
    video.viewCount !== null && formatViews(video.viewCount),
    video.publishedAt && formatDate(video.publishedAt),
  ].filter(Boolean);
  const moment = hit?.spoken?.start ?? null;
  const transcript = link("/transcript/", {
    v: video.id,
    ...(hit?.spoken && { find: terms.join(" ") }),
    ...(moment !== null && { at: String(moment) }),
  });

  return (
    <li className="flex flex-col">
      <a
        href={watchUrl(video.id)}
        target="_blank"
        rel="noreferrer"
        className="group rounded-lg"
      >
        <div className="relative aspect-video overflow-hidden rounded-lg bg-panel">
          {video.thumbnailUrl && (
            <Image
              src={video.thumbnailUrl}
              referrerPolicy="no-referrer"
              alt=""
              fill
              className="object-cover"
            />
          )}
          {video.durationSeconds !== null && (
            <span className="absolute right-1.5 bottom-1.5 rounded bg-black/80 px-1.5 py-0.5 text-xs font-medium text-white tabular-nums">
              {formatDuration(video.durationSeconds)}
            </span>
          )}
        </div>
        <h2
          title={video.title}
          className="mt-2.5 line-clamp-2 leading-snug font-medium group-hover:underline"
        >
          <Highlight text={video.title} terms={terms} />
        </h2>
      </a>
      <p className="mt-1 text-sm text-muted">
        <Highlight text={video.channelTitle} terms={terms} />
      </p>
      <p className="text-sm text-muted">{facts.join(" · ")}</p>
      {!video.available && (
        <p className="text-sm text-danger">No longer on YouTube</p>
      )}
      {video.job && (
        <p className="mt-1 text-sm text-muted">
          <TranscriptStatus video={video} job={video.job} />
        </p>
      )}
      {hit?.snippet && (
        <p className="mt-1.5 line-clamp-3 text-sm break-words text-muted">
          In description: <Highlight text={hit.snippet} terms={terms} />
        </p>
      )}
      {hit && hit.times.length > 0 && video.durationSeconds && (
        <div className="mt-1.5">
          <MomentLine
            times={hit.times}
            duration={video.durationSeconds}
            current={moment}
            href={(time) => watchUrl(video.id, time)}
          />
        </div>
      )}
      {hit?.spoken && (
        <p className="line-clamp-5 text-sm break-words text-muted">
          {moment !== null ? (
            <a
              href={watchUrl(video.id, moment)}
              target="_blank"
              rel="noreferrer"
              className="text-accent hover:underline"
            >
              Said at {formatDuration(moment)}
            </a>
          ) : (
            "In transcript"
          )}
          : <Highlight text={hit.spoken.snippet} terms={terms} />
        </p>
      )}
      <div className="mt-1 -ml-1.5 flex flex-wrap items-center">
        {children}
        {isSaved && (
          <Link
            href={transcript}
            aria-label={`${video.hasTranscript ? "Transcript of" : "Add a transcript to"} ${video.title}`}
            className="rounded px-1.5 py-1 text-sm text-muted hover:text-ink hover:underline"
          >
            {video.hasTranscript ? "Transcript" : "Add transcript"}
          </Link>
        )}
      </div>
    </li>
  );
}
