import { expect, test, vi } from "vitest";

import { assistant } from "../src/lib/ai";
import {
  answerQuestion,
  findDescribed,
  findSpoken,
  readAnswer,
} from "../src/lib/ask";
import { Problem } from "../src/lib/problem";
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
const ROOM = 3200;
const sources = findSpoken(["budget", "salt"], [], videos, transcripts, ROOM);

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
  const found = findSpoken(["pasta"], [], videos, transcripts, ROOM);
  expect(new Set(found.map(({ video }) => video.title))).toEqual(
    new Set(["Pasta"]),
  );
});

test("stays within what a free plan takes", () => {
  const texts = Array.from({ length: 200 }, (_, n) =>
    (n % 5 ? "other " : "budget ").repeat(40),
  );
  const long = [transcript("money", texts)];
  const sent = findSpoken(["budget"], [], videos, long, ROOM);
  const length = sent.reduce((sum, { text }) => sum + text.length, 0);
  expect(length).toBeGreaterThan(8000);
  expect(length).toBeLessThan(13_000);
});

test("descriptions go without links and tags", () => {
  const [found] = findDescribed(["tomato"], [], videos, ROOM);
  expect(found).toMatchObject({ text: "Tomato", spoken: false, start: null });
});

test.each([
  ["Budget [2]. Salt [5][2].", [["Budget", [1]], [". Salt", [2, 1]], [".", []]]],
  ["A 【2】 b [4-5] c [2, 9]", [["A", [1]], [" b", [2, 3]], [" c", [1]]]],
  // A range that covers everything would be no help.
  ["All [1-99]", [["All", [1, 2, 3, 4, 5]]]],
  ["**Bold** [1]", [["Bold", [1]]]],
  ["No sources at all", []],
  ["Only a wrong one [9]", []],
  ["NOT_FOUND", []],
])("reads the answer %s", (written, parts) => {
  expect(
    readAnswer(written, sources).parts.map((p) => [p.text, p.sources]),
  ).toEqual(parts);
});

type Sent = { instructions: string; message: string };

/** Answers with these, one after the other, and remembers what was asked. */
function fakeWriter(...replies: (string | Problem)[]) {
  const sent: Sent[] = [];
  const write = async (instructions: string, message: string) => {
    sent.push({ instructions, message });
    const reply = replies[sent.length - 1];
    if (reply === undefined) throw new Error("asked once too often");
    if (reply instanceof Problem) throw reply;
    return reply;
  };
  return { sent, write };
}

/** Nearly fills the small room by itself. */
const rambling = (word: string) =>
  Array.from({ length: 40 }, () => `${word} `.repeat(60));

test("reads everything if it fits, whatever words are used", async () => {
  const { sent, write } = fakeWriter("Budget [2].");
  const answer = await answerQuestion(
    "How can I stop overspending?",
    "transcripts",
    videos,
    transcripts,
    { write, read: null },
  );
  expect(sent).toHaveLength(1);
  expect(sent[0].message).toContain('Video "Money talk" by A channel');
  expect(sent[0].message).toContain("[2] (0:30) Make a budget every month");
  expect(sent[0].message).toContain("Add salt");
  expect(answer.sources[0].text).toBe("Make a budget every month");
});

test("finds answers that use other words if there's less room", async () => {
  const { sent, write } = fakeWriter("budget, बजट, Spending", "Budget [2].");
  const answer = await answerQuestion(
    "How can I stop overspending?",
    "transcripts",
    [...videos, video("long")],
    [...transcripts, transcript("long", rambling("words"))],
    { write, read: null },
  );
  expect(sent[1].message).toContain("Make a budget every month");
  expect(sent[1].message).not.toContain("words");
  expect(answer.sources[0].text).toBe("Make a budget every month");
});

test("reads the videos picked from a large library in full", async () => {
  const names = Array.from({ length: 40 }, (_, n) => `v${n}`);
  const { sent, write } = fakeWriter("tax\nVIDEOS: 3, 99", "It is [1].");
  const answer = await answerQuestion(
    "What's the point of the third one?",
    "transcripts",
    names.map((name) => video(name)),
    names.map((name) => transcript(name, rambling(`about-${name}`))),
    { write: async () => "", read: write },
  );
  expect(sent[0].message).toContain('[3] "v2" by A channel');
  expect(sent[1].message.match(/about-v2\b/g)).toHaveLength(40 * 60);
  expect(answer.sources[0].video.title).toBe("v2");
});

test("less is sent if Gemini's limit is reached", async () => {
  const limit = new Problem("Gemini's limit is used up.", "limit");
  const { sent, write } = fakeWriter("Salt [7].");
  const answer = await answerQuestion("Salt?", "transcripts", videos, transcripts, {
    read: fakeWriter(limit).write,
    write,
  });
  expect(sent).toHaveLength(1);
  expect(answer.sources[0].text).toBe("Add salt");

  // Asking Gemini once more would only take longer, but Groq may respond.
  const silent = new Problem("Gemini isn't responding.", "unavailable");
  for (const hasOther of [true, false]) {
    const other = fakeWriter("Salt [7].");
    const answer = answerQuestion("Salt?", "transcripts", videos, transcripts, {
      read: fakeWriter(silent).write,
      write: other.write,
      hasOther,
    });
    if (hasOther) expect((await answer).sources).toHaveLength(1);
    else await expect(answer).rejects.toThrow("isn't responding");
  }

  const wrong = new Problem("Gemini didn't accept its key.", "bad_key");
  await expect(
    answerQuestion("Salt?", "transcripts", videos, transcripts, {
      read: fakeWriter(wrong).write,
      write,
    }),
  ).rejects.toThrow("didn't accept");
});

test("a follow-up question comes with what was said before", async () => {
  const { sent, write } = fakeWriter("Stick to it [3].");
  const earlier = {
    question: "How do I save?",
    answer: { parts: [{ text: "Make a budget", sources: [1] }], sources },
  };
  const nothing = {
    question: "And zebras?",
    answer: { parts: [], sources: [] },
  };
  await answerQuestion(
    "What comes after that?",
    "transcripts",
    videos,
    transcripts,
    { write, read: null },
    [earlier, nothing],
  );
  const { message } = sent[0];
  expect(message).toContain(
    'Question: How do I save?\nAnswer: Make a budget (from "Money talk", "Pasta")',
  );
  expect(message).toContain("And zebras?\nAnswer: Nothing was found.");
  expect(message).toMatch(/to answer now: What comes after that\?$/);
});

test("nothing is sent without anything to go on", async () => {
  const { sent, write } = fakeWriter();
  const ask = (texts: typeof transcripts) =>
    answerQuestion("zebras?", "transcripts", [...videos, video("long")], texts, {
      write,
      read: null,
    });
  const none = { parts: [], sources: [] };
  expect(await ask([])).toEqual(none);
  expect(sent).toHaveLength(0);

  // The words couldn't be had, and the question's own match nothing.
  vi.spyOn(console, "warn").mockImplementation(() => {});
  expect(
    await ask([...transcripts, transcript("long", rambling("words"))]),
  ).toEqual(none);
  expect(sent).toHaveLength(1);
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
    const written = assistant({ groq: "g", gemini: "k" }).write("a", "b", 5);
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
  expect(await assistant({ gemini: "k" }).read!("a", "b", 5)).toBe("Hi");
  expect(models).toEqual(["gemini-3.5-flash-lite", "gemini-3.1-flash-lite"]);
});

test("only Gemini gets long texts", async () => {
  const requests = fakeInternet(() => reply("Hi"));
  await assistant({ groq: "g", gemini: "k" }).read!("a", "b", 5);
  expect(requests.map(({ url }) => url.host)).toEqual([
    "generativelanguage.googleapis.com",
  ]);
  expect(assistant({ groq: "g" }).read).toBeNull();
});

test("says when to try again, and what's missing", async () => {
  fakeInternet(
    () => new Response("", { status: 429, headers: { "retry-after": "1200" } }),
  );
  await expect(assistant({ groq: "g" }).write("a", "b", 5)).rejects.toThrow(
    "about 21 minutes",
  );
  await expect(assistant({}).write("a", "b", 5)).rejects.toThrow("Settings");
});
