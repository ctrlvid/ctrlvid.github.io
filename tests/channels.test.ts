import { beforeEach, expect, test, vi } from "vitest";

import { makeBackup, restoreBackup } from "../src/lib/backup";
import {
  checkChannel,
  checkChannels,
  findChannels,
  followChannel,
  isNew,
  loadOlder,
  markSeen,
  unfollowChannel,
} from "../src/lib/channels";
import { database } from "../src/lib/db";
import { removeKey, saveVideo, setAutomatic } from "../src/lib/library";
import { readChannel } from "../src/lib/youtube";
import { fakeInternet, id, item, video, youtubeError } from "./helpers";

const UC = (name: string) => `UC${name.padEnd(22, "x")}`;
const ID = UC("one");

beforeEach(async () => {
  const db = await database();
  for (const store of db.objectStoreNames) await db.clear(store);
  await db.put("settings", { youtube: "y-key", gemini: "g-key" }, "keys");
});

const channels = async () => (await database()).getAll("channels");
const HOUR = 60 * 60 * 1000;

async function follow(wanted: string) {
  for (const channel of (await findChannels(wanted)).channels) {
    await followChannel(channel);
  }
}

/** YouTube with one channel, @one, which has these videos. */
function fakeYouTube(uploads: string[], pageSize = 50) {
  const state = { uploads, failing: null as Response | null };
  const requests = fakeInternet((url) => {
    if (state.failing) return state.failing.clone();
    const query = url.searchParams;
    const what = url.pathname.split("/").at(-1);

    if (what === "search") {
      const known = query.get("q") === "channel one";
      return known
        ? { items: [UC("two"), ID, ID].map((one) => ({ id: { channelId: one } })) }
        : { items: [] };
    }
    if (what === "channels") {
      const known =
        query.get("forHandle") === "one" ||
        query.get("id")?.split(",").includes(ID);
      return known
        ? {
            items: [
              {
                id: ID,
                snippet: {
                  title: "Channel one",
                  description: "About it",
                  customUrl: "@one",
                  thumbnails: { medium: { url: "https://yt3.ggpht.com/a" } },
                },
                statistics: { subscriberCount: "1200" },
                contentDetails: { relatedPlaylists: { uploads: "UUone-long-enough" } },
              },
            ],
          }
        : {};
    }
    if (what === "playlistItems") {
      const start = Number(query.get("pageToken") ?? 0);
      const end = start + pageSize;
      return {
        items: state.uploads
          .slice(start, end)
          .map((videoId) => ({ contentDetails: { videoId } })),
        ...(end < state.uploads.length && { nextPageToken: String(end) }),
      };
    }
    return {
      items: query
        .get("id")!
        .split(",")
        .filter((one) => one !== id("private"))
        .map((one) => item(one)),
    };
  });
  return { state, requests };
}

test.each([
  ["@one", { by: "forHandle", value: "one" }],
  ["https://www.youtube.com/@one/videos", { by: "forHandle", value: "one" }],
  ["youtube.com/@%E0%A4%B9", { by: "forHandle", value: "ह" }],
  [`https://youtube.com/channel/${ID}`, { by: "id", value: ID }],
  [ID, { by: "id", value: ID }],
  ["https://youtube.com/user/old", { by: "forUsername", value: "old" }],
  ["https://m.youtube.com/c/Name", { by: "forHandle", value: "Name" }],
  ["https://youtube.com/watch?v=dQw4w9WgXcQ", null],
  ["https://youtu.be/dQw4w9WgXcQ", null],
  ["https://example.com/@one", null],
  ["https://youtube.com.evil.example/@one", null],
  ["https://youtube.com/@%E0%A4%A", null],
  ["@", null],
  ["one", null],
  ["", null],
])("reads the channel in %s", (link, expected) =>
  expect(readChannel(link)).toEqual(expected),
);

test("finds channels by name, without following them yet", async () => {
  const { requests } = fakeYouTube([id("a")]);

  expect(await findChannels("  channel one ")).toEqual({
    channels: [
      {
        id: ID,
        title: "Channel one",
        thumbnailUrl: "https://yt3.ggpht.com/a",
        uploadsId: "UUone-long-enough",
        handle: "@one",
        description: "About it",
        subscribers: 1200,
      },
    ],
    problems: [],
  });
  expect(await channels()).toEqual([]);
  expect(requests.map(({ url }) => url.pathname.split("/").at(-1))).toEqual([
    "search",
    "channels",
  ]);
  expect((await findChannels("nothing like it")).channels).toEqual([]);
});

test("links and @names don't use up the day's searches", async () => {
  const { requests } = fakeYouTube([]);
  const found = await findChannels(`@one, ${ID} @nobody`);
  expect(found.channels.map(({ title }) => title)).toEqual(["Channel one"]);
  expect(found.problems).toEqual(["@nobody: no such channel. Try its name."]);
  expect(requests.some(({ url }) => url.pathname.endsWith("/search"))).toBe(
    false,
  );
});

test("says what to do when a search can't be done", async () => {
  const { state, requests } = fakeYouTube([]);
  await expect(findChannels("  ")).rejects.toThrow("Type a channel's name");
  await expect(
    findChannels("https://youtu.be/dQw4w9WgXcQ"),
  ).rejects.toThrow("isn't a link to a YouTube channel");
  expect(requests).toEqual([]);
  state.failing = youtubeError(403, "quotaExceeded");
  await expect(findChannels("channel one")).rejects.toThrow("link or @name");
});

test("follows a channel once, without saving its videos", async () => {
  fakeYouTube([id("b"), id("private"), id("a")]);
  const [found] = (await findChannels("@one")).channels;
  await followChannel(found);
  await followChannel(found);

  const [channel, ...others] = await channels();
  expect(others).toEqual([]);
  expect(channel.videos.map((one) => one.id)).toEqual([id("b"), id("a")]);
  // Only shown when choosing, so there's no need to keep it.
  expect(channel).not.toHaveProperty("subscribers");
  expect(await (await database()).count("videos")).toBe(0);
  expect(await (await database()).count("jobs")).toBe(0);
});

test("a channel without videos is fine", async () => {
  const { state } = fakeYouTube([]);
  await follow("@one");
  expect(await channels()).toMatchObject([{ videos: [], nextPage: null }]);
  state.failing = youtubeError(404, "playlistNotFound");
  await checkChannel(ID);
  expect(await channels()).toMatchObject([{ videos: [], problem: null }]);
});

test("looks for new videos only after some hours", async () => {
  const { state, requests } = fakeYouTube([id("a")]);
  await follow("@one");
  const before = requests.length;

  await checkChannels();
  expect(requests).toHaveLength(before);

  state.uploads = [id("b"), id("a")];
  const db = await database();
  const [channel] = await channels();
  await db.put("channels", { ...channel, checkedAt: Date.now() - 7 * HOUR });
  await checkChannels();

  // Two units of the day's quota.
  expect(requests).toHaveLength(before + 2);
  const [checked] = await channels();
  expect(checked.videos.map((one) => one.id)).toEqual([id("b"), id("a")]);
  expect(checked.seenAt).toBe(channel.seenAt);
});

test("a failed check is explained, and keeps what's known", async () => {
  const { state, requests } = fakeYouTube([id("a")]);
  await follow("@one");
  const db = await database();
  const [channel] = await channels();
  await db.put("channels", { ...channel, checkedAt: 0 });
  await db.put("channels", { ...channel, id: UC("two"), checkedAt: 0 });
  state.failing = youtubeError(403, "quotaExceeded");
  const before = requests.length;

  await checkChannels();

  // The others would fail as well.
  expect(requests).toHaveLength(before + 1);
  const [failed] = await channels();
  expect(failed.problem).toContain("limit for today");
  expect(failed.videos).toHaveLength(1);

  state.failing = null;
  await checkChannels();
  expect((await channels()).map(({ problem }) => problem)).toEqual([
    null,
    null,
  ]);
});

test("shows older videos page by page", async () => {
  fakeYouTube(
    ["e", "d", "c", "b", "a"].map((name) => id(name)),
    2,
  );
  await follow("@one");
  const names = async () =>
    (await channels())[0].videos.map((one) => one.id[0]).join("");
  expect(await names()).toBe("ed");
  await loadOlder(ID);
  expect(await names()).toBe("edcb");
  await loadOlder(ID);
  await loadOlder(ID);
  expect(await names()).toBe("edcba");
  // Starts over, so there can't be a gap.
  await checkChannel(ID);
  expect(await names()).toBe("ed");
});

test("knows what's new", async () => {
  const now = Date.now();
  expect(isNew({ publishedAt: new Date(now).toISOString() }, now - 1)).toBe(
    true,
  );
  expect(isNew({ publishedAt: "2020-01-01T00:00:00Z" }, now)).toBe(false);
  expect(isNew({ publishedAt: null }, 0)).toBe(false);

  fakeYouTube([id("a")]);
  await follow("@one");
  const db = await database();
  await db.put("channels", { ...(await channels())[0], seenAt: 5 });
  await markSeen(ID);
  expect((await channels())[0].seenAt).toBeGreaterThan(5);
});

test("only saved videos get an automatic transcript", async () => {
  fakeYouTube([id("a"), id("b")]);
  await setAutomatic(true);
  await follow("@one");
  const db = await database();
  expect(await db.count("jobs")).toBe(0);

  const [{ videos }] = await channels();
  await saveVideo(videos[0]);
  await saveVideo(videos[0]);
  await saveVideo(video("song", { isMusic: true }));
  expect(await db.getAllKeys("jobs")).toEqual([id("a")]);
  expect(await db.count("videos")).toBe(2);

  await unfollowChannel(ID);
  await markSeen(ID);
  expect(await channels()).toEqual([]);
  expect(await db.count("videos")).toBe(2);
});

test("needs the YouTube key, and says so", async () => {
  await removeKey("youtube");
  const { requests } = fakeYouTube([]);
  await expect(findChannels("@one")).rejects.toThrow("free YouTube key");
  await checkChannels();
  expect(requests).toEqual([]);
});

test("channels move along to another browser", async () => {
  fakeYouTube([id("a")]);
  await follow("@one");
  const file = await makeBackup();
  expect(await restoreBackup(file)).toMatchObject({ channels: 0 });
  await unfollowChannel(ID);
  expect(await restoreBackup(file)).toMatchObject({ channels: 1 });
  await checkChannels();
  await vi.waitFor(async () =>
    expect(await channels()).toMatchObject([
      { title: "Channel one", videos: [{ id: id("a") }] },
    ]),
  );

  const strange = JSON.parse(file);
  strange.channels = [
    null,
    { id: "UCshort", uploadsId: "UUone-long-enough" },
    { id: UC("bad"), uploadsId: "../../videos" },
    {
      id: UC("ok"),
      uploadsId: "UUone-long-enough",
      thumbnailUrl: "https://evil.example/x.png",
    },
  ];
  expect(await restoreBackup(JSON.stringify(strange))).toMatchObject({
    channels: 1,
  });
  const added = await (await database()).get("channels", UC("ok"));
  expect(added).toMatchObject({ title: UC("ok"), thumbnailUrl: null });
});
