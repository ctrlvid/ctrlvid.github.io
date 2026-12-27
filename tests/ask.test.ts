import { expect, test } from "vitest";

import { writer } from "../src/lib/ai";
import {
  answerQuestion,
  findDescribed,
  findSpoken,
  readAnswer,
} from "../src/lib/ask";
import { fakeInternet, refused, transcript, video } from "./helpers";

const videos = [
  video("money", { title: "Money talk", description: "All about budgets" }),
  video("pasta", { title: "Pasta", description: "https://a.b #tag Tomato" }),
];
const transcripts = [
  transcript("money", [
    "Hello and welcome",
    "Make a budget every month",
    "Then stick to it",
    "Something else entirely",
    "Bye",
  ]),
  transcript("pasta", ["Boil the water", "Add salt"]),
];
const sources = findSpoken(["budget", "salt"], [], videos, transcripts);

test("takes the best passages with those around them, in order", () => {
  expect(sources.map(({ text }) => text)).toEqual([
    "Hello and welcome",
    "Make a budget every month",
    "Then stick to it",
    "Boil the water",
    "Add salt",
  ]);
  expect(sources[1]).toMatchObject({ start: 30, spoken: true });
});

test("naming a video finds what's said in it", () => {
  const found = findSpoken(["pasta"], [], videos, transcripts);
  expect(new Set(found.map(({ video }) => video.title))).toEqual(
    new Set(["Pasta"]),
  );
});

test("stays within what a free plan takes", () => {
  const texts = Array.from({ length: 200 }, (_, n) =>
    (n % 5 ? "other " : "budget ").repeat(40),
  );
  const long = [transcript("money", texts)];
  const sent = findSpoken(["budget"], [], videos, long);
  const length = sent.reduce((sum, { text }) => sum + text.length, 0);
  expect(length).toBeGreaterThan(8000);
  expect(length).toBeLessThan(13_000);
});

test("descriptions go without links and tags", () => {
  const [found] = findDescribed(["tomato"], [], videos);
  expect(found).toMatchObject({ text: "Tomato", spoken: false, start: null });
});

test.each([
  ["Budget [2]. Salt [5][2].", [["Budget", [1]], [". Salt", [2, 1]], [".", []]]],
  ["A 【2】 b [4-5] c [2, 9]", [["A", [1]], [" b", [2, 3]], [" c", [1]]]],
  ["**Bold** [1]", [["Bold", [1]]]],
  ["No sources at all", []],
  ["Only a wrong one [9]", []],
  ["NOT_FOUND", []],
])("reads the answer %s", (written, parts) => {
  expect(
    readAnswer(written, sources).parts.map((p) => [p.text, p.sources]),
  ).toEqual(parts);
});

test("finds answers that use other words", async () => {
  const asked: string[] = [];
  const answer = await answerQuestion(
    "How can I stop overspending?",
    "transcripts",
    videos,
    transcripts,
    async (instructions, message) => {
      asked.push(instructions + message);
      return asked.length === 1 ? "budget, बजट, Spending" : "Budget [2].";
    },
  );
  expect(asked[1]).toContain('Video "Money talk" by A channel');
  expect(asked[1]).toContain("[2] Make a budget every month");
  expect(answer.sources[0].text).toBe("Make a budget every month");
});

test("nothing is sent without anything to go on", async () => {
  const never = async () => {
    throw new Error("asked");
  };
  const none = { parts: [], sources: [] };
  expect(
    await answerQuestion("budget?", "transcripts", videos, [], never),
  ).toEqual(none);
  // The words couldn't be had, and the question's own match nothing.
  expect(
    await answerQuestion("zebras?", "transcripts", videos, transcripts, never),
  ).toEqual(none);
});

const reply = (content: string) => ({ choices: [{ message: { content } }] });

test("Gemini steps in when Groq has no room", async () => {
  for (const [status, hosts] of [
    [429, ["api.groq.com", "generativelanguage.googleapis.com"]],
    [500, ["api.groq.com", "generativelanguage.googleapis.com"]],
    [401, ["api.groq.com"]],
  ] as const) {
    const requests = fakeInternet((url) =>
      url.host === "api.groq.com" ? refused(status) : reply("Hi"),
    );
    const written = writer({ groq: "g", gemini: "k" })("a", "b", 5);
    if (status === 401) await expect(written).rejects.toThrow("Groq didn't");
    else expect(await written).toBe("Hi");
    expect(requests.map(({ url }) => url.host)).toEqual(hosts);
  }
});

test("a busy Gemini model isn't the only one", async () => {
  const models: string[] = [];
  fakeInternet((_, init) => {
    models.push(JSON.parse(String(init.body)).model);
    return models.length === 1 ? refused(503) : reply("Hi");
  });
  expect(await writer({ gemini: "k" })("a", "b", 5)).toBe("Hi");
  expect(models).toEqual(["gemini-3.5-flash-lite", "gemini-3.1-flash-lite"]);
});

test("says when to try again, and what's missing", async () => {
  fakeInternet(
    () => new Response("", { status: 429, headers: { "retry-after": "1200" } }),
  );
  await expect(writer({ groq: "g" })("a", "b", 5)).rejects.toThrow(
    "about 21 minutes",
  );
  await expect(writer({})("a", "b", 5)).rejects.toThrow("Settings");
});
