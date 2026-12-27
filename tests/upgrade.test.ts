import { openDB } from "idb";
import { expect, test } from "vitest";

import { database, getKeys } from "../src/lib/db";
import { id, transcript, video } from "./helpers";

test("a library from before an update keeps everything", async () => {
  // What the first version made.
  const old = await openDB("ctrlvid", 1, {
    upgrade(db) {
      db.createObjectStore("videos", { keyPath: "id" });
      db.createObjectStore("transcripts", { keyPath: "videoId" });
      db.createObjectStore("jobs", { keyPath: "videoId" });
      db.createObjectStore("settings");
    },
  });
  await old.put("videos", video("one"));
  await old.put("transcripts", transcript("one", ["Hello"]));
  await old.put("jobs", { videoId: id("two"), doneSeconds: 300 });
  await old.put("settings", { gemini: "g-key" }, "keys");
  old.close();

  const db = await database();

  expect(await db.get("videos", id("one"))).toEqual(video("one"));
  expect(await db.get("transcripts", id("one"))).toEqual(
    transcript("one", ["Hello"]),
  );
  expect(await db.get("jobs", id("two"))).toMatchObject({ doneSeconds: 300 });
  expect(await getKeys()).toEqual({ gemini: "g-key" });
  expect(await db.getAll("collections")).toEqual([]);
  expect(await db.getAll("channels")).toEqual([]);
});
