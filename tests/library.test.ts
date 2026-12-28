import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { makeBackup, readBackup, restoreBackup } from "../src/lib/backup";
import { database, getKeys, type Job } from "../src/lib/db";
import {
  addVideos,
  createCollection,
  deleteCollection,
  deleteEverything,
  deleteTranscript,
  getAutomatic,
  refreshOldVideos,
  removeKey,
  removeVideo,
  renameCollection,
  requestAllTranscripts,
  requestTranscript,
  saveKey,
  saveTranscript,
  setAutomatic,
  setHindiLetters,
  setInCollection,
  stopAllTranscripts,
  stopTranscript,
} from "../src/lib/library";
import { nextQuotaReset, transcribeNextPart } from "../src/lib/queue";
import { fakeInternet, id, item, refused, video, youtubeError } from "./helpers";

beforeEach(async () => {
  const db = await database();
  for (const store of db.objectStoreNames) {
    await db.clear(store);
  }
  await db.put("settings", { youtube: "y-key", gemini: "g-key" }, "keys");
});
afterEach(() => void vi.useRealTimers());

const jobs = async () => (await database()).getAll("jobs");
const passages = async (name: string) =>
  (await (await database()).get("transcripts", id(name)))?.passages;

async function save(...videos: ReturnType<typeof video>[]) {
  for (const one of videos) await (await database()).put("videos", one);
}

/** Transcribes like Gemini: one line every 100 seconds. */
function fakeGemini(reply?: () => unknown) {
  const parts: [string, number, number][] = [];
  fakeInternet((_, init) => {
    const [{ uri, processing }] = JSON.parse(String(init.body)).input;
    const start = parseInt(processing.start_offset);
    const end = parseInt(processing.end_offset);
    parts.push([uri.slice(-11).replace(/x+$/, ""), start, end]);
    const answer = reply?.();
    if (answer) return answer;
    const lines = [];
    for (let time = start; time < end; time += 100) {
      const seconds = String(time % 60).padStart(2, "0");
      lines.push(`[${Math.floor(time / 60)}:${seconds}] Words at ${time}`);
    }
    return {
      status: "completed",
      steps: [
        {
          type: "model_output",
          content: [{ type: "text", text: lines.join("\n") }],
        },
      ],
    };
  });
  return parts;
}

test("adds videos once, and says what's wrong with the rest", async () => {
  fakeInternet((url) => ({
    items: url.searchParams
      .get("id")!
      .split(",")
      .filter((one) => one !== id("gone"))
      .map((one) => item(one)),
  }));
  const links = `https://youtu.be/${id("first")}, ${id("gone")}
    https://example.com ${id("second")} ${id("first")}`;

  expect(await addVideos(links)).toEqual({
    added: 2,
    already: 0,
    problems: [
      "https://example.com: not a YouTube video link",
      `${id("gone")}: private or deleted`,
    ],
  });
  const before = await (await database()).get("videos", id("first"));
  expect(await addVideos(id("first"))).toMatchObject({ added: 0, already: 1 });
  const after = await (await database()).get("videos", id("first"));
  expect(after?.savedAt).toBe(before?.savedAt);
  expect(await (await database()).get("settings", "changes")).toBe(2);
  await expect(addVideos(" ")).rejects.toThrow("at least one");
});

test("without a YouTube key, titles come first and the rest with the key", async () => {
  await removeKey("youtube");
  fakeInternet((url) =>
    url.host === "www.youtube.com"
      ? { title: "A title", author_name: "A channel" }
      : { items: [item(id("one"))] },
  );
  await addVideos(id("one"));
  const one = async () => (await database()).get("videos", id("one"));
  expect(await one()).toMatchObject({ title: "A title", titleOnly: true });

  await saveKey("youtube", "a-new-key");
  await vi.waitFor(async () => {
    const video = await one();
    expect(video).toMatchObject({ description: "About it" });
    expect(video).not.toHaveProperty("titleOnly");
  });

  // Adding it again without the key doesn't lose any of that.
  await removeKey("youtube");
  expect(await addVideos(id("one"))).toMatchObject({ already: 1 });
  expect(await one()).toMatchObject({ description: "About it" });
});

test("a video of unknown length is done up to its end", async () => {
  await save(video("some", { durationSeconds: null, titleOnly: true }));
  await requestAllTranscripts();
  const parts: number[] = [];
  fakeInternet((_, init) => {
    const { start_offset } = JSON.parse(String(init.body)).input[0].processing;
    const start = parseInt(start_offset);
    parts.push(start);
    // It's 7 minutes long.
    const heard = Math.min(300, 420 - start);
    const lines = [];
    for (let time = start; time < start + heard; time += 60) {
      lines.push(`[${time / 60}:00] Minute ${time / 60}`);
    }
    return {
      status: "completed",
      usage: {
        input_tokens_by_modality: [{ modality: "video", tokens: heard * 25 }],
      },
      steps: [
        {
          type: "model_output",
          content: [{ type: "text", text: lines.join("\n") }],
        },
      ],
    };
  });

  while ((await transcribeNextPart()) === 0);

  expect(parts).toEqual([0, 300]);
  expect(await jobs()).toEqual([]);
  expect((await passages("some"))?.at(-1)).toEqual({
    start: 360,
    text: "Minute 6",
  });
  const known = await (await database()).get("videos", id("some"));
  expect(known?.durationSeconds).toBe(420);
});

test("removing a video removes all about it", async () => {
  await save(video("one"));
  await saveTranscript(id("one"), "Hello");
  await requestTranscript(id("one"));
  await removeVideo(id("one"));
  expect(await (await database()).count("videos")).toBe(0);
  expect(await passages("one")).toBeUndefined();
  expect(await jobs()).toEqual([]);
});

test("a pasted transcript replaces the last, and ends the wait", async () => {
  await save(video("one"));
  await requestTranscript(id("one"));
  await saveTranscript(id("one"), "First");
  await saveTranscript(id("one"), "Second");
  expect(await passages("one")).toEqual([{ start: null, text: "Second" }]);
  expect(await jobs()).toEqual([]);
  await expect(saveTranscript(id("one"), "0:00\n0:01")).rejects.toThrow("words");
  await deleteTranscript(id("one"));
  expect(await passages("one")).toBeUndefined();
});

test("details are updated before they're a month old", async () => {
  const day = 24 * 60 * 60 * 1000;
  await save(
    video("old", { checkedAt: Date.now() - 26 * day, savedAt: 7 }),
    video("gone", { checkedAt: Date.now() - 26 * day }),
    video("new", { checkedAt: Date.now() - 5 * day }),
  );
  const requests = fakeInternet(() => ({ items: [item(id("old"))] }));

  await refreshOldVideos();
  await refreshOldVideos();

  expect(requests).toHaveLength(1);
  expect(requests[0].url.searchParams.get("id")).not.toContain("new");
  const db = await database();
  expect(await db.get("videos", id("old"))).toMatchObject({
    title: `Video ${id("old")}`,
    savedAt: 7,
  });
  expect(await db.get("videos", id("gone"))).toMatchObject({
    available: false,
    title: "gone",
  });
});

test("a video is done in parts, the shortest first", async () => {
  await save(video("long", { durationSeconds: 750 }));
  await save(video("short", { durationSeconds: 90 }));
  await requestAllTranscripts();
  const parts = fakeGemini();

  while ((await transcribeNextPart()) === 0);

  expect(parts).toEqual([
    ["short", 0, 90],
    ["long", 0, 300],
    ["long", 300, 600],
    ["long", 600, 750],
  ]);
  expect(await jobs()).toEqual([]);
  expect(await passages("long")).toEqual(
    [0, 100, 200, 300, 400, 500, 600, 700].map((time) => ({
      start: time,
      text: `Words at ${time}`,
    })),
  );
});

test("goes on where it left off", async () => {
  await save(video("long", { durationSeconds: 750 }));
  await requestTranscript(id("long"));
  const parts = fakeGemini();
  await transcribeNextPart();
  expect(await jobs()).toMatchObject([{ doneSeconds: 300, busyUntil: null }]);
  await requestTranscript(id("long"));
  await transcribeNextPart();
  expect(parts[1]).toEqual(["long", 300, 600]);
});

test("asking for all leaves out what can't or needn't be done", async () => {
  await save(
    video("song", { isMusic: true }),
    video("live", { durationSeconds: null }),
    video("gone", { available: false }),
    video("done"),
    video("wanted"),
  );
  await saveTranscript(id("done"), "Hello");
  await requestAllTranscripts();
  expect((await jobs()).map(({ videoId }) => videoId)).toEqual([id("wanted")]);
  await stopAllTranscripts();
  expect(await jobs()).toEqual([]);
});

test("stopping one while it's worked on keeps it stopped", async () => {
  await save(video("long", { durationSeconds: 750 }), video("short"));
  await requestTranscript(id("long"));
  fakeGemini(() => void stopTranscript(id("long")));
  await transcribeNextPart();
  expect(await jobs()).toEqual([]);

  await save(video("short", { durationSeconds: 60 }));
  await requestTranscript(id("short"));
  fakeInternet(async () => {
    await stopTranscript(id("short"));
    return {
      status: "completed",
      steps: [
        { type: "model_output", content: [{ type: "text", text: "[0:01] Hi" }] },
      ],
    };
  });
  await transcribeNextPart();
  expect(await passages("short")).toBeUndefined();
});

test.each([
  [refused(429, "per day"), "today"],
  [refused(429, "slow down"), "for now"],
  [refused(400, "API key not valid"), "Gemini key"],
])("a shared problem holds up every video: %#", async (reply, problem) => {
  await save(video("one", { durationSeconds: 60 }), video("two"));
  await requestAllTranscripts();
  const parts = fakeGemini(() => reply.clone());

  expect(await transcribeNextPart()).toBe(0);
  const wait = await transcribeNextPart();

  expect(wait).toBeGreaterThan(0);
  // One try with each model at most, and only for one video.
  expect(new Set(parts.map(([name]) => name))).toEqual(new Set(["one"]));
  const held = await jobs();
  expect(held).toHaveLength(2);
  for (const job of held) {
    expect(job.problem).toContain(problem);
    expect(job.resumeAt! - Date.now()).toBeGreaterThan(4 * 60_000 - 1000);
    expect(job.failed).toBe(false);
  }

  // A new key may have room, and "try now" doesn't wait either.
  fakeInternet(() => ({}));
  await saveKey("gemini", "another-key");
  expect((await jobs()).every(({ resumeAt }) => resumeAt === null)).toBe(true);
});

test("a busy service is tried again in smaller parts, up to a point", async () => {
  await save(video("long", { durationSeconds: 750 }));
  await requestTranscript(id("long"));
  const parts = fakeGemini(() => refused(503));
  let tries = 0;
  let job: Job;

  do {
    await transcribeNextPart();
    [job] = await jobs();
    if (!job.failed) {
      expect(job.resumeAt).toBeGreaterThan(Date.now());
      await (await database()).put("jobs", { ...job, resumeAt: null });
    }
  } while (!job.failed && ++tries < 20);

  expect(tries).toBe(8);
  expect(parts[0][2]).toBe(300);
  expect(parts.at(-1)![2]).toBe(150);
  expect(job).toMatchObject({ failed: true, problem: "Google is busy." });
  expect(await transcribeNextPart()).toBeGreaterThan(0);
});

test("a problem with one video doesn't stop the next", async () => {
  await save(video("bad", { durationSeconds: 60 }), video("good"));
  await requestAllTranscripts();
  let calls = 0;
  fakeGemini(() => (++calls === 1 ? refused(403) : undefined));
  while ((await transcribeNextPart()) === 0);
  expect(await jobs()).toMatchObject([
    { videoId: id("bad"), failed: true, doneSeconds: 0 },
  ]);
  expect(await passages("good")).toHaveLength(6);
});

test("knows when nobody speaks", async () => {
  await save(video("quiet", { durationSeconds: 60 }));
  await requestTranscript(id("quiet"));
  fakeGemini(() => ({
    status: "completed",
    steps: [
      { type: "model_output", content: [{ type: "text", text: "NO_SPEECH" }] },
    ],
  }));
  await transcribeNextPart();
  expect(await jobs()).toMatchObject([
    { failed: true, problem: "Nobody seems to speak in this video." },
  ]);
});

test("does nothing without a key", async () => {
  await save(video("one"));
  await requestTranscript(id("one"));
  await removeKey("gemini");
  const parts = fakeGemini();
  expect(await transcribeNextPart()).toBeGreaterThan(0);
  expect(parts).toEqual([]);
});

test.each([
  // Winter, summer, and the days the clocks change.
  ["2026-12-27T20:00:00Z", "2026-12-28T08:00:00Z"],
  ["2026-07-01T06:59:59Z", "2026-07-01T07:00:00Z"],
  ["2026-07-01T07:00:00Z", "2026-07-02T07:00:00Z"],
  ["2026-03-08T09:00:00Z", "2026-03-09T07:00:00Z"],
  ["2026-11-01T08:00:00Z", "2026-11-02T08:00:00Z"],
])("Google's day after %s starts at %s", (now, next) => {
  expect(new Date(nextQuotaReset(Date.parse(now))).toISOString()).toBe(
    next.replace("Z", ".000Z"),
  );
});

test("only keys that work are saved, and other keys stay", async () => {
  fakeInternet(() => youtubeError(400, "badRequest", "API key not valid"));
  await expect(saveKey("youtube", "wrong-key")).rejects.toThrow("accept");
  await expect(saveKey("gemini", "wrong-key")).rejects.toThrow("accept");
  await expect(saveKey("groq", "wrong-key")).rejects.toThrow("accept");
  await expect(saveKey("groq", "two words")).rejects.toThrow("look like");
  fakeInternet(() => youtubeError(403, "quotaExceeded"));
  await saveKey("youtube", " new-key-1 ");
  expect(await getKeys()).toEqual({ youtube: "new-key-1", gemini: "g-key" });
  await removeKey("youtube");
  expect(await getKeys()).toEqual({ gemini: "g-key" });
});

test("a library can be moved to another browser, without the keys", async () => {
  await save(video("one"), video("two"));
  await saveTranscript(id("one"), "0:00\nHello\n0:40\nBye");
  const file = await makeBackup();
  expect(file).not.toContain("-key");

  await removeVideo(id("one"));
  await saveTranscript(id("two"), "Mine");
  expect(await restoreBackup(file)).toEqual({
    videos: 1,
    transcripts: 1,
    collections: 0,
    channels: 0,
  });
  expect(await passages("one")).toHaveLength(2);
  expect(await passages("two")).toEqual([{ start: null, text: "Mine" }]);
  expect(await restoreBackup(file)).toEqual({
    videos: 0,
    transcripts: 0,
    collections: 0,
    channels: 0,
  });
});

test("files are checked before anything is taken from them", () => {
  for (const text of ["", "[]", "null", '{"format":"other"}', "\0"]) {
    expect(() => readBackup(text)).toThrow("isn't a CtrlVid library");
  }
  const file = {
    format: "ctrlvid-library",
    version: 1,
    videos: [
      null,
      { id: "../../etc" },
      {
        ...video("one"),
        thumbnailUrl: "https://evil.example/track.gif",
        durationSeconds: "x",
        extra: 1,
      },
    ],
    transcripts: [
      { videoId: id("one"), passages: [{ start: -5, text: "Hi" }, 3] },
      { videoId: id("two"), passages: [] },
    ],
  };
  const read = readBackup(JSON.stringify(file));
  expect(read.videos).toHaveLength(1);
  expect(read.videos[0]).toMatchObject({
    thumbnailUrl: null,
    durationSeconds: null,
  });
  expect(read.videos[0]).not.toHaveProperty("extra");
  expect(read.transcripts).toEqual([
    { videoId: id("one"), byAi: false, passages: [{ start: null, text: "Hi" }] },
  ]);
  expect(() =>
    readBackup(JSON.stringify({ ...file, version: 2 })),
  ).toThrow("newer");
});

const collections = async () =>
  (await (await database()).getAll("collections"))
    .map(({ name, videoIds }) => [name, videoIds] as const)
    .sort();

test("videos can be put in collections and taken out", async () => {
  await save(video("one"), video("two"));
  const study = await createCollection("  Study   time ", id("one"));
  const food = await createCollection("Food");
  await setInCollection(study, id("two"), true);
  await setInCollection(study, id("two"), true);
  await setInCollection(food, id("one"), true);
  expect(await collections()).toEqual([
    ["Food", [id("one")]],
    ["Study time", [id("one"), id("two")]],
  ]);

  await setInCollection(study, id("one"), false);
  await removeVideo(id("two"));
  expect(await collections()).toEqual([
    ["Food", [id("one")]],
    ["Study time", []],
  ]);

  await deleteCollection(food);
  expect(await (await database()).count("videos")).toBe(1);
  // Gone in the meantime, for example in another tab.
  await setInCollection(food, id("one"), true);
  await renameCollection(food, "Other");
  expect(await collections()).toEqual([["Study time", []]]);
});

test("collections need names that can be told apart", async () => {
  const food = await createCollection("Food");
  const other = await createCollection("Other");
  await expect(createCollection("  ")).rejects.toThrow("a name");
  await expect(createCollection("fOOD")).rejects.toThrow("already have");
  await expect(renameCollection(other, "food")).rejects.toThrow("already");
  await renameCollection(food, "FOOD");
  expect((await collections()).map(([name]) => name)).toEqual([
    "FOOD",
    "Other",
  ]);
});

test("new videos only get a transcript by themselves if that's on", async () => {
  fakeInternet((url) => ({
    items: url.searchParams
      .get("id")!
      .split(",")
      .map((one) =>
        item(
          one,
          one === id("live") ? { contentDetails: { duration: "P0D" } } : {},
          one === id("song") ? { categoryId: "10" } : {},
        ),
      ),
  }));
  expect(await getAutomatic()).toBe(false);
  await addVideos(id("before"));
  expect(await jobs()).toEqual([]);

  await setAutomatic(true);
  await addVideos([id("new"), id("song"), id("live"), id("before")].join(" "));
  expect((await jobs()).map(({ videoId }) => videoId)).toEqual([id("new")]);

  await setAutomatic(false);
  await addVideos(id("later"));
  expect(await jobs()).toHaveLength(1);

  // It can't work without the key, so nothing should wait for it.
  await setAutomatic(true);
  await removeKey("gemini");
  await addVideos(id("nokey"));
  expect(await jobs()).toHaveLength(1);
});

test("Hindi is written in the letters chosen in Settings", async () => {
  await save(video("one"), video("two"));
  const asked: string[] = [];
  fakeInternet((_, init) => {
    asked.push(JSON.parse(String(init.body)).input[1].text);
    return refused(500);
  });

  await requestTranscript(id("one"));
  await transcribeNextPart();
  await stopTranscript(id("one"));
  await setHindiLetters("hindi");
  await requestTranscript(id("two"));
  await transcribeNextPart();

  expect(asked[0]).toContain("in English letters");
  expect(asked.at(-1)).toContain("in Hindi (Devanagari) letters");
});

test("collections move along to another browser", async () => {
  await save(video("one"), video("two"));
  const food = await createCollection("Food", id("one"));
  await createCollection("Study", id("two"));
  const file = await makeBackup();

  await deleteCollection(food);
  await createCollection("food", id("two"));
  expect(await restoreBackup(file)).toMatchObject({ collections: 0 });
  expect(await collections()).toEqual([
    ["Study", [id("two")]],
    ["food", [id("two"), id("one")]],
  ]);

  const strange = JSON.parse(file);
  strange.collections = [
    { id: "x", name: "New", videoIds: [id("one"), id("gone"), 7] },
    { id: "y", name: "", videoIds: [] },
    { id: "z", name: "No list" },
    null,
  ];
  expect(await restoreBackup(JSON.stringify(strange))).toMatchObject({
    collections: 1,
  });
  expect(await collections()).toContainEqual(["New", [id("one")]]);
});

test("deletes everything", async () => {
  const db = await database();
  await db.put("videos", video("one"));
  await requestTranscript(id("one"));
  await createCollection("Mine", id("one"));
  await deleteEverything();
  for (const store of db.objectStoreNames) {
    expect(await db.count(store)).toBe(0);
  }
  expect(await getKeys()).toEqual({});
});
