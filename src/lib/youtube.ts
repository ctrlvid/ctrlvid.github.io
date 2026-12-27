import type { Channel, Video } from "./db";
import { Problem } from "./problem";

const API = "https://www.googleapis.com/youtube/v3";
const MAX_IDS_PER_REQUEST = 50;
/** Where websites get what they need to show a video. Takes no key. */
const TITLES = "https://www.youtube.com/oembed";
const TITLES_AT_ONCE = 6;
/** YouTube's number for the category. */
const MUSIC = "10";

export const VIDEO_ID = /^[\w-]{11}$/;
const HOSTS = [
  "youtube.com",
  "www.youtube.com",
  "m.youtube.com",
  "music.youtube.com",
];
const SHORT_HOSTS = ["youtu.be", "www.youtu.be"];

/** The ID in a link to a video, or null if it isn't one. */
export function readVideoId(link: string): string | null {
  const value = link.trim();
  if (VIDEO_ID.test(value)) return value;
  if (!value || /\s/.test(value)) return null;

  let url: URL;
  try {
    url = new URL(value.includes("://") ? value : `https://${value}`);
  } catch {
    return null;
  }
  if (!["http:", "https:"].includes(url.protocol)) return null;

  const [first, second] = url.pathname.split("/").filter(Boolean);
  let id: string | null | undefined;
  if (SHORT_HOSTS.includes(url.hostname)) id = first;
  else if (!HOSTS.includes(url.hostname)) return null;
  else if (url.pathname === "/watch") id = url.searchParams.get("v");
  else if (["shorts", "embed", "live"].includes(first)) id = second;

  return id && VIDEO_ID.test(id) ? id : null;
}

/** A channel, and what YouTube looks it up by. */
type ChannelRef = { by: "id" | "forHandle" | "forUsername"; value: string };

const CHANNEL_ID = /^UC[\w-]{22}$/;
// Handles may use any letters, so only rule out what separates things.
const CHANNEL_NAME = /^[^\s/?#&@,]{1,100}$/;

/**
 * Read a link to a channel, a @name or an ID, or null if it's none of those.
 *
 * Old /c/name links can't be looked up as such, but YouTube turned most of
 * them into @names.
 */
export function readChannel(link: string): ChannelRef | null {
  const value = link.trim();
  if (CHANNEL_ID.test(value)) return { by: "id", value };
  if (value.startsWith("@")) return named("forHandle", value.slice(1));

  let parts: string[];
  try {
    const url = new URL(value.includes("://") ? value : `https://${value}`);
    if (
      !["http:", "https:"].includes(url.protocol) ||
      !HOSTS.includes(url.hostname)
    ) {
      return null;
    }
    parts = url.pathname.split("/").filter(Boolean).map(decodeURIComponent);
  } catch {
    return null;
  }

  const [kind = "", name = ""] = parts;
  if (kind.startsWith("@")) return named("forHandle", kind.slice(1));
  if (kind === "channel" && CHANNEL_ID.test(name)) {
    return { by: "id", value: name };
  }
  if (kind === "user") return named("forUsername", name);
  if (kind === "c") return named("forHandle", name);
  return null;
}

const named = (by: ChannelRef["by"], value: string) =>
  CHANNEL_NAME.test(value) ? { by, value } : null;

type ChannelItem = {
  id: string;
  snippet: {
    title: string;
    description?: string;
    customUrl?: string;
    thumbnails?: Record<string, { url: string }>;
  };
  contentDetails?: { relatedPlaylists?: { uploads?: string } };
  statistics?: { subscriberCount?: string; hiddenSubscriberCount?: boolean };
};

/** A channel someone could follow, with what helps to recognize it. */
export type FoundChannel = Pick<
  Channel,
  "id" | "title" | "thumbnailUrl" | "uploadsId"
> & {
  /** Its @name. */
  handle: string | null;
  description: string;
  /** Missing if the channel hides it. */
  subscribers: number | null;
};

/** Look a channel up by its link, @name or ID, or null if there's none. */
export async function fetchChannel(
  key: string,
  { by, value }: ChannelRef,
): Promise<FoundChannel | null> {
  const [found] = await lookUpChannels(key, { [by]: value });
  return found ?? null;
}

const MAX_FOUND = 10;

/**
 * Search channels by name, the best matches first.
 *
 * A free key can do this 100 times a day. Looking one up by its link or @name
 * doesn't count toward that.
 */
export async function searchChannels(
  key: string,
  words: string,
): Promise<FoundChannel[]> {
  const query = new URLSearchParams({
    part: "id",
    type: "channel",
    q: words,
    maxResults: String(MAX_FOUND),
  });
  let ids: string[];
  try {
    const { items = [] } = await get<{ id: { channelId: string } }>(
      "search",
      query,
      key,
    );
    ids = [...new Set(items.map(({ id }) => id.channelId))];
  } catch (error) {
    if (error instanceof Problem && error.reason === "day_limit") {
      throw new Problem(
        "Your YouTube key's 100 name searches for today are used up. Paste the channel's link or @name instead.",
        "day_limit",
      );
    }
    throw error;
  }
  if (ids.length === 0) return [];

  const found = await lookUpChannels(key, { id: ids.join(",") });
  // In the order of the search, not whatever order they came in.
  return ids.flatMap((id) => found.find((one) => one.id === id) ?? []);
}

async function lookUpChannels(
  key: string,
  which: Record<string, string>,
): Promise<FoundChannel[]> {
  const query = new URLSearchParams({
    part: "snippet,contentDetails,statistics",
    ...which,
  });
  const { items = [] } = await get<ChannelItem>("channels", query, key);
  return items.map(({ id, snippet, contentDetails, statistics }) => {
    const pictures = snippet.thumbnails ?? {};
    return {
      id,
      title: snippet.title,
      thumbnailUrl: (pictures.medium ?? pictures.default)?.url ?? null,
      uploadsId:
        contentDetails?.relatedPlaylists?.uploads ?? `UU${id.slice(2)}`,
      handle: snippet.customUrl ?? null,
      description: snippet.description ?? "",
      subscribers:
        statistics?.subscriberCount && !statistics.hiddenSubscriberCount
          ? Number(statistics.subscriberCount)
          : null,
    };
  });
}

/** Up to 50 of a channel's videos, newest first. Costs 2 units of 10,000. */
export async function fetchUploads(
  key: string,
  uploadsId: string,
  page: string | null = null,
): Promise<{ videos: Video[]; nextPage: string | null }> {
  const query = new URLSearchParams({
    part: "contentDetails",
    playlistId: uploadsId,
    maxResults: String(MAX_IDS_PER_REQUEST),
    ...(page && { pageToken: page }),
  });
  const { items = [], nextPageToken } = await get<{
    contentDetails: { videoId: string };
  }>("playlistItems", query, key);
  const ids = items.map((item) => item.contentDetails.videoId);
  const found = await fetchVideos(key, ids);
  return {
    videos: ids.flatMap((id) => found.get(id) ?? []),
    nextPage: nextPageToken ?? null,
  };
}

type Item = {
  id: string;
  snippet: {
    title: string;
    description?: string;
    channelTitle?: string;
    publishedAt?: string;
    categoryId?: string;
    thumbnails?: Record<string, { url: string }>;
  };
  contentDetails?: { duration?: string };
  statistics?: { viewCount?: string };
};

/** Look videos up without a key: only the title, channel and picture. */
export async function fetchTitles(
  ids: string[],
): Promise<Map<string, Video>> {
  const found = new Map<string, Video>();
  const left = [...ids];

  async function work() {
    for (let id = left.shift(); id; id = left.shift()) {
      const video = await fetchTitle(id);
      if (video) found.set(id, video);
    }
  }
  await Promise.all(Array.from({ length: TITLES_AT_ONCE }, work));
  return found;
}

async function fetchTitle(id: string): Promise<Video | null> {
  const query = new URLSearchParams({
    format: "json",
    url: `https://www.youtube.com/watch?v=${id}`,
  });
  let body;
  try {
    const response = await fetch(`${TITLES}?${query}`, {
      signal: AbortSignal.timeout(20_000),
    });
    // Private, deleted, or not allowed on other sites.
    if ([400, 401, 403, 404].includes(response.status)) return null;
    if (!response.ok) throw unreachable();
    body = await response.json();
  } catch {
    throw unreachable();
  }

  const channelTitle = String(body.author_name ?? "");
  const picture = String(body.thumbnail_url ?? "");
  const now = Date.now();
  return {
    id,
    title: String(body.title || id),
    description: "",
    channelTitle,
    thumbnailUrl: picture.startsWith("https://i.ytimg.com/") ? picture : null,
    publishedAt: null,
    titleOnly: true,
    durationSeconds: null,
    viewCount: null,
    available: true,
    // What YouTube names the channels of record labels and artists.
    isMusic: /VEVO$| - Topic$/.test(channelTitle),
    savedAt: now,
    checkedAt: now,
  };
}

/** Look videos up. Ones YouTube doesn't know, or won't show, are missing. */
export async function fetchVideos(
  key: string,
  ids: string[],
): Promise<Map<string, Video>> {
  const found = new Map<string, Video>();

  for (let start = 0; start < ids.length; start += MAX_IDS_PER_REQUEST) {
    const query = new URLSearchParams({
      part: "snippet,contentDetails,statistics",
      id: ids.slice(start, start + MAX_IDS_PER_REQUEST).join(","),
    });
    const { items = [] } = await get<Item>("videos", query, key);
    for (const item of items) found.set(item.id, readItem(item));
  }

  return found;
}

function readItem({ id, snippet, contentDetails, statistics }: Item): Video {
  const pictures = snippet.thumbnails ?? {};
  const picture =
    pictures.standard ?? pictures.high ?? pictures.medium ?? pictures.default;
  const now = Date.now();
  return {
    id,
    title: snippet.title,
    description: snippet.description ?? "",
    channelTitle: snippet.channelTitle ?? "",
    thumbnailUrl: picture?.url ?? null,
    publishedAt: snippet.publishedAt ?? null,
    durationSeconds: readDuration(contentDetails?.duration),
    viewCount: statistics?.viewCount ? Number(statistics.viewCount) : null,
    available: true,
    isMusic: snippet.categoryId === MUSIC,
    savedAt: now,
    checkedAt: now,
  };
}

/** Live and upcoming streams say "P0D", which means "not known yet". */
export function readDuration(value: string | undefined): number | null {
  const match = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(
    value ?? "",
  );
  if (!match) return null;
  const [days, hours, minutes, seconds] = match
    .slice(1)
    .map((part) => Number(part ?? 0));
  return ((days * 24 + hours) * 60 + minutes) * 60 + seconds || null;
}

type Page<T> = { items?: T[]; nextPageToken?: string };

async function get<T>(
  what: string,
  query: URLSearchParams,
  key: string,
): Promise<Page<T>> {
  let response: Response;
  let body;
  try {
    response = await fetch(`${API}/${what}?${query}`, {
      // Not in the address, which can end up in logs.
      headers: { "x-goog-api-key": key },
      signal: AbortSignal.timeout(20_000),
    });
    body = await response.json();
  } catch {
    throw unreachable();
  }
  if (response.ok) return body;

  const reason: string = body?.error?.errors?.[0]?.reason ?? "";
  const { status } = response;

  if (reason === "quotaExceeded") {
    throw new Problem(
      "Your YouTube key's free limit for today is used up. It starts again at midnight Pacific Time.",
      "day_limit",
    );
  }
  if (reason === "accessNotConfigured") {
    throw new Problem(
      "The key is right, but YouTube isn't turned on for it yet. Do step 2 in Settings, wait a minute, and try again.",
      "not_enabled",
    );
  }
  if (reason === "playlistNotFound") return {};
  if (status === 429 || status >= 500 || /rateLimit/i.test(reason)) {
    throw unreachable();
  }
  if (status === 403) {
    throw new Problem(
      "This key isn't allowed to use YouTube here. In Google Cloud, let it use the YouTube Data API v3, or create a new key.",
      "bad_key",
    );
  }
  if (status === 400 && /API key/.test(body?.error?.message ?? "")) {
    throw new Problem(
      "YouTube didn't accept this key. Copy the whole key and add it again in Settings.",
      "bad_key",
    );
  }
  console.error("YouTube:", body);
  throw new Problem("YouTube couldn't do that. Try again later.", "rejected");
}

const unreachable = () =>
  new Problem("Couldn't reach YouTube. Try again in a minute.", "unavailable");
