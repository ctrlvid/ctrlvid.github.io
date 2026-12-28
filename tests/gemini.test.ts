import { expect, test, vi } from "vitest";

import { readLines, refusal, transcribe } from "../src/lib/gemini";
import { fakeInternet, refused } from "./helpers";

test.each([
  ["[00:00] Hi\n[00:15] there", 0, 60, [[0, "Hi"], [15, "there"]], true],
  // Minutes past an hour, hours, and hours left out.
  ["[61:40] a", 3600, 3800, [[3700, "a"]], true],
  ["[1:01:40] a", 3600, 3800, [[3700, "a"]], true],
  ["[01:40] a\n[02:00] b", 3600, 3800, [[3700, "a"], [3720, "b"]], true],
  ["[11:40] a\n[12:00] b", 4200, 4400, [[4300, "a"], [4320, "b"]], true],
  // Counted from where the part starts, or from somewhere else.
  ["[00:00] a\n[01:30] b", 600, 750, [[600, "a"], [690, "b"]], true],
  ["[90:00] a\n[91:30] b", 9600, 9750, [[9600, "a"], [9690, "b"]], true],
  // One odd time, one that goes back, and one just past the end.
  [
    "[10:05] a\n[59:00] b\n[10:02] c", 600, 700,
    [[605, "a"], [605, "b"], [605, "c"]], true,
  ],
  ["[10:02] a\n[11:03] b", 600, 660, [[602, "a"], [660, "b"]], true],
  ["Sure!\n[00:01] a\nmore\n\n[00:02]", 0, 60, [[1, "a more"]], true],
  ["[0:0] a\n[0:8] b", 0, 60, [[0, "a"], [8, "b"]], true],
  ["[00:01:  a\n[00:09]b", 0, 60, [[1, "a"], [9, "b"]], true],
  // Times that ran off, and minutes left out.
  [
    "[10:00] a\n[15:00] b\n[20:00] c", 600, 700,
    [[600, "a"], [650, "b"], [700, "c"]], false,
  ],
  ["[00:00] a\n[04:50] b", 0, 300, [[0, "a"], [290, "b"]], false],
  ["[00:00] a", 0, 300, [[0, "a"]], false],
  ["NO_SPEECH", 0, 300, [], true],
  ["[00:00] NO_SPEECH", 0, 300, [], true],
  ["I can't do that.", 0, 60, null, false],
  ["", 0, 60, null, false],
] as const)("reads what was written: %j", (text, start, end, lines, sure) => {
  expect(readLines(text, start, end)).toEqual({ lines, sure });
});

const written = (text: string, status = "completed") => ({
  status,
  steps: [
    { type: "thought", signature: "x" },
    { type: "model_output", content: [{ type: "text", text }] },
  ],
});

test("asks for one part of a video", async () => {
  const requests = fakeInternet(() => written("[00:01] Hi"));

  expect(await transcribe("key", "dQw4w9WgXcQ", 0, 60)).toEqual({
    lines: [[1, "Hi"]],
    endsAt: null,
  });

  const body = JSON.parse(String(requests[0].init.body));
  expect(body.input[0]).toMatchObject({
    uri: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
    processing: { start_offset: "0s", end_offset: "60s" },
  });
  expect(requests[0].url.href).not.toContain("key");
});

test("says which letters to write Hindi in", async () => {
  const requests = fakeInternet(() => written("[00:01] Hi"));
  await transcribe("key", "dQw4w9WgXcQ", 0, 60);
  await transcribe("key", "dQw4w9WgXcQ", 0, 60, { hindi: "hindi" });

  const [english, hindi] = requests.map(
    ({ init }) => JSON.parse(String(init.body)).input[1].text,
  );
  expect(english).toContain("write it in English letters");
  expect(hindi).toContain("write it in Hindi (Devanagari) letters");
});

test.each([503, 429])("turns to the backup model after %i", async (status) => {
  const models: string[] = [];
  fakeInternet((_, init) => {
    models.push(JSON.parse(String(init.body)).model);
    return models.length === 1 ? refused(status) : written("[00:01] Hi");
  });
  const { lines } = await transcribe("key", "dQw4w9WgXcQ", 0, 60);
  expect(lines).toHaveLength(1);
  expect(models).toEqual(["gemini-3.5-flash-lite", "gemini-3.1-flash-lite"]);
});

test("the first model explains if both fail", async () => {
  let calls = 0;
  fakeInternet(() => refused(++calls === 1 ? 429 : 500));
  await expect(transcribe("key", "dQw4w9WgXcQ", 0, 60)).rejects.toThrow(
    "limit is used up for now",
  );
});

test("something left out is only accepted when asked to", async () => {
  fakeInternet(() => written("[00:01] Hi"));
  const part = ["key", "dQw4w9WgXcQ", 0, 300] as const;
  await expect(transcribe(...part)).rejects.toMatchObject({
    reason: "doubtful",
  });
  const accepted = await transcribe(...part, { acceptDoubtful: true });
  expect(accepted.lines).toHaveLength(1);
});

const heard = (text: string, seconds: number) => ({
  ...written(text),
  usage: {
    input_tokens_by_modality: [
      { modality: "text", tokens: 56 },
      { modality: "video", tokens: seconds * 25 },
    ],
  },
});

test.each([
  // The video ends within the part, or goes on after it.
  [0, heard("[00:01] Hi", 19.2), { lines: [[1, "Hi"]], endsAt: 19 }],
  [300, heard("[05:01] Hi\n[06:40] Bye", 128), { endsAt: 428 }],
  [0, heard("[00:01] a\n[02:00] b\n[04:00] c", 300), { endsAt: null }],
  // The count can't be right, or there is none.
  [0, heard("[00:01] a\n[02:00] b\n[04:00] c", 100), { endsAt: null }],
  [0, written("[00:01] a\n[02:00] b\n[04:00] c"), { endsAt: null }],
  // Asked for more than there is.
  [300, refused(400, "corrupted"), { lines: [], endsAt: 300 }],
])("finds out where a video ends: %#", async (start, reply, part) => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  fakeInternet(() => reply);
  expect(
    await transcribe("key", "dQw4w9WgXcQ", start, start + 300, {
      lengthKnown: false,
    }),
  ).toMatchObject(part);
});

test("a video that can't be heard at all isn't one that has ended", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  fakeInternet(() => refused(400, "corrupted"));
  for (const [start, lengthKnown] of [
    [0, false],
    [300, true],
  ] as const) {
    await expect(
      transcribe("key", "dQw4w9WgXcQ", start, start + 300, { lengthKnown }),
    ).rejects.toMatchObject({ reason: "rejected" });
  }
});

test("a reply that was cut short counts as busy", async () => {
  fakeInternet(() => written("[00:01] Hi", "incomplete"));
  await expect(transcribe("key", "dQw4w9WgXcQ", 0, 60)).rejects.toMatchObject({
    reason: "unavailable",
  });
});

test.each([
  [400, "API key not valid", "bad_key", null],
  [401, "", "bad_key", null],
  [403, "", "not_public", null],
  [429, "Quota exceeded per day", "day_limit", null],
  [429, "Please retry in 34.5s.", "limit", 34.5],
  [500, "", "unavailable", null],
  [400, "invalid_request", "rejected", null],
])("understands refusal %i %s", (status, text, reason, retryAfter) => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  expect(refusal(status, text)).toMatchObject({ reason, retryAfter });
});
