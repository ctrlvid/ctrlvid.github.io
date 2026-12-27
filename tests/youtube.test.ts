import { expect, test } from "vitest";

import { fetchTitles, fetchVideos, readDuration, readVideoId } from "../src/lib/youtube";
import { fakeInternet, item, youtubeError } from "./helpers";

const ID = "dQw4w9WgXcQ";

test.each([
  `https://www.youtube.com/watch?v=${ID}`,
  `https://youtube.com/watch?v=${ID}&t=30`,
  `https://youtu.be/${ID}?si=abc`,
  `https://www.youtu.be/${ID}`,
  `https://www.youtube.com/shorts/${ID}`,
  `https://www.youtube.com/embed/${ID}`,
  `https://www.youtube.com/live/${ID}?feature=share`,
  `https://m.youtube.com/watch?v=${ID}`,
  `music.youtube.com/watch?v=${ID}`,
  ID,
  `  ${ID}  `,
])("finds the video in %s", (link) => expect(readVideoId(link)).toBe(ID));

test.each([
  "",
  "not-a-video-id",
  `https://example.com/watch?v=${ID}`,
  "https://youtube.com/channel/UC123",
  "https://youtube.com/watch?v=invalid",
  "https://youtube.com/watch",
  "https://youtu.be/",
  "https://youtube.com/shorts/",
  `ftp://youtube.com/watch?v=${ID}`,
  `https://youtube.com.evil.example/watch?v=${ID}`,
  `javascript:alert(1)//${ID}`,
  `https://youtu.be/${ID} and more`,
])("finds no video in %s", (link) => expect(readVideoId(link)).toBeNull());

test.each([
  ["PT1H2M3S", 3723],
  ["P1DT1S", 86401],
  ["PT45S", 45],
  ["P0D", null],
  [undefined, null],
])("reads the length %s", (value, seconds) =>
  expect(readDuration(value)).toBe(seconds),
);

test("asks for 50 videos at a time, with the key out of the address", async () => {
  const requests = fakeInternet((url) => ({
    items: url.searchParams.get("id")!.split(",").map((one) => item(one)),
  }));
  const ids = Array.from({ length: 70 }, (_, n) => `id${n}`.padEnd(11, "x"));

  const found = await fetchVideos("secret-key", ids);

  expect(found.size).toBe(70);
  expect(requests.map(({ url }) => url.host)).toEqual(
    Array(2).fill("www.googleapis.com"),
  );
  expect(requests[0].url.href).not.toContain("secret");
  expect(found.get(ids[0])).toMatchObject({
    durationSeconds: 3723,
    viewCount: 5_000_000_000,
    thumbnailUrl: "https://i.ytimg.com/vi/x/hqdefault.jpg",
    isMusic: false,
  });
});

test.each([
  [youtubeError(400, "badRequest", "API key not valid."), "didn't accept"],
  [youtubeError(403, "accessNotConfigured"), "step 2"],
  [youtubeError(403, "forbidden"), "isn't allowed"],
  [youtubeError(403, "quotaExceeded"), "limit for today"],
  [youtubeError(503, "backendError"), "Couldn't reach"],
  [new TypeError("Failed to fetch"), "Couldn't reach"],
  [new Response("<html>"), "Couldn't reach"],
])("explains problem %#", async (reply, message) => {
  fakeInternet(() => reply);
  await expect(fetchVideos("key", [ID])).rejects.toThrow(message);
});

test("finds titles without a key", async () => {
  const requests = fakeInternet((url) => {
    const id = url.searchParams.get("url")!.slice(-11);
    if (id === "gonexxxxxxx") return new Response("Bad Request", { status: 400 });
    if (id === "privatexxxx") return new Response("", { status: 401 });
    return {
      title: `Title of ${id}`,
      author_name: id === "songxxxxxxx" ? "SomebodyVEVO" : "A channel",
      thumbnail_url: "https://i.ytimg.com/vi/x/hqdefault.jpg",
    };
  });
  const ids = Array.from({ length: 20 }, (_, n) => `id${n}`.padEnd(11, "x"));

  const found = await fetchTitles([
    ...ids,
    "gonexxxxxxx",
    "privatexxxx",
    "songxxxxxxx",
  ]);

  expect(requests).toHaveLength(23);
  expect(requests[0].url.host).toBe("www.youtube.com");
  expect([...found.keys()].sort()).toEqual([...ids, "songxxxxxxx"].sort());
  expect(found.get(ids[0])).toMatchObject({
    title: `Title of ${ids[0]}`,
    titleOnly: true,
    durationSeconds: null,
    isMusic: false,
  });
  expect(found.get("songxxxxxxx")?.isMusic).toBe(true);
});

test("says so if titles can't be had", async () => {
  for (const reply of [new TypeError("off"), new Response("", { status: 500 })]) {
    fakeInternet(() => reply);
    await expect(fetchTitles([ID])).rejects.toThrow("Couldn't reach YouTube");
  }
});
