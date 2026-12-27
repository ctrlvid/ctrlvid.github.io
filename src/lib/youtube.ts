import type { Video } from "./db";
import { Problem } from "./problem";

const API = "https://www.googleapis.com/youtube/v3/videos";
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
    const { items = [] } = await get(`${API}?${query}`, key);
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

async function get(url: string, key: string): Promise<{ items?: Item[] }> {
  let response: Response;
  let body;
  try {
    response = await fetch(url, {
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
