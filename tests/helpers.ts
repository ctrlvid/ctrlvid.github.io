import { vi } from "vitest";

import type { Transcript, Video } from "../src/lib/db";

/** YouTube IDs have 11 characters. */
export const id = (name: string) => name.padEnd(11, "x");

export const video = (name: string, more: Partial<Video> = {}): Video => ({
  id: id(name),
  title: name,
  description: "",
  channelTitle: "A channel",
  thumbnailUrl: null,
  publishedAt: "2024-05-01T10:30:00Z",
  durationSeconds: 600,
  viewCount: 10,
  available: true,
  isMusic: false,
  savedAt: 1,
  checkedAt: 1,
  ...more,
});

export const transcript = (name: string, texts: string[]): Transcript => ({
  videoId: id(name),
  byAi: true,
  passages: texts.map((text, index) => ({ start: index * 30, text })),
});

export const item = (videoId: string, more = {}, snippet = {}) => ({
  id: videoId,
  snippet: {
    title: `Video ${videoId}`,
    description: "About it",
    channelTitle: "A channel",
    publishedAt: "2024-05-01T10:30:00Z",
    categoryId: "22",
    thumbnails: { high: { url: "https://i.ytimg.com/vi/x/hqdefault.jpg" } },
    ...snippet,
  },
  contentDetails: { duration: "PT1H2M3S" },
  statistics: { viewCount: "5000000000" },
  ...more,
});

type Handler = (url: URL, init: RequestInit) => unknown;

/** Answers requests instead of the internet, and remembers them. */
export function fakeInternet(handler: Handler) {
  const requests: { url: URL; init: RequestInit }[] = [];
  vi.stubGlobal("fetch", async (address: string, init: RequestInit = {}) => {
    const url = new URL(address);
    requests.push({ url, init });
    const reply = await handler(url, init);
    if (reply instanceof Error) throw reply;
    return reply instanceof Response ? reply : Response.json(reply);
  });
  return requests;
}

export const refused = (status: number, body: unknown = {}) =>
  new Response(JSON.stringify(body), { status });

export const youtubeError = (status: number, reason: string, message = "No") =>
  refused(status, { error: { message, errors: [{ reason }] } });
