import { expect, test } from "vitest";

import { search } from "../src/lib/search";
import { makeSnippet, matcher, splitTerms } from "../src/lib/words";
import { id, transcript, video } from "./helpers";

test.each([
  ["How do I learn Python?", ["learn", "python"]],
  ["what is this", ["what", "is", "this"]],
  ["C++ and Node.js!", ["c++", "node.js"]],
  ["「做饭」？今天", ["做饭", "今天"]],
  ["“don’t” Don’t", ["don’t"]],
  ["पैसे कैसे बचाएं?", ["पैसे", "कैसे", "बचाएं"]],
  ["??? !!", []],
])("splits %s", (query, terms) => expect(splitTerms(query)).toEqual(terms));

test.each([
  // Beginnings, and other forms.
  ["cook", "Cooking at home", true],
  ["saving", "She saves money", true],
  ["saved", "How to save", true],
  ["running", "He runs", true],
  ["fry", "Frying onions", true],
  ["cook", "an overcooked egg", false],
  ["saving", "a savage dog", false],
  // Short words only whole.
  ["ai", "AI is here", true],
  ["ai", "The main aim", false],
  ["c++", "Learn C++ now", true],
  ["c++", "Learn C now", false],
  ["做饭", "今天我们做饭了", true],
  ["पैसे", "अपने पैसे बचाओ", true],
  ["a.c", "abc", false],
])("looks for %s in %s", (term, text, found) =>
  expect(matcher(term).test(text)).toBe(found),
);

test("snippets show the word without cutting others", () => {
  const text = `${"before ".repeat(40)}needle ${"after ".repeat(60)}`;
  const snippet = makeSnippet(text, ["needle"])!;
  expect(snippet).toMatch(/^…before .*needle .*after…$/);
  expect(snippet.length).toBeLessThan(190);
  expect(makeSnippet("short text", ["short"])).toBe("short text");
  expect(makeSnippet("other", ["short"])).toBeNull();
});

const videos = [
  video("pasta", {
    title: "Cooking pasta",
    description: "The best tomato sauce",
    viewCount: 1,
    publishedAt: "2024-01-01T00:00:00Z",
  }),
  video("money", {
    title: "Saving money",
    channelTitle: "Finance with Anna",
    viewCount: 9,
    publishedAt: "2023-01-01T00:00:00Z",
  }),
  video("talk", {
    title: "A long talk",
    viewCount: 5,
    publishedAt: "2025-01-01T00:00:00Z",
  }),
];
const transcripts = [
  transcript("talk", [
    "We talk about money a lot",
    "Nothing here",
    "Cooking saves money, really",
  ]),
];
const titles = (query: string, sort?: "newest" | "views") =>
  search(query, videos, transcripts, sort).hits.map(({ video }) => video.title);

test("every word has to be somewhere", () => {
  expect(titles("cooking tomato")).toEqual(["Cooking pasta"]);
  expect(titles("cooking money")).toEqual(["A long talk"]);
  expect(titles("tomato money")).toEqual([]);
  expect(titles("anna")).toEqual(["Saving money"]);
  expect(titles("")).toEqual([]);
});

test("orders results", () => {
  expect(titles("money")).toEqual(["Saving money", "A long talk"]);
  expect(titles("money", "newest")).toEqual(["A long talk", "Saving money"]);
  expect(titles("money", "views")).toEqual(["Saving money", "A long talk"]);
});

test("points at the moment with most of the words, and at all of those", () => {
  const [both] = search("cooking money", videos, transcripts).hits;
  expect(both.spoken).toEqual({
    start: 60,
    snippet: "Cooking saves money, really",
  });
  expect(both.times).toEqual([60]);

  const hit = search("money", videos, transcripts).hits.find(
    ({ video }) => video.id === id("talk"),
  )!;
  expect(hit.times).toEqual([0, 60]);
});

test("corrects typos only if nothing matches", () => {
  const result = search("coking pastta", videos, transcripts);
  expect(result.corrected).toBe("cooking pasta");
  expect(result.hits).toHaveLength(1);
  expect(search("money", videos, transcripts).corrected).toBeNull();
  expect(search("zzzzzz", videos, transcripts)).toMatchObject({
    corrected: null,
    hits: [],
  });
});

test("odd characters are harmless", () => {
  for (const query of ["(", "[a-z", "\\", "%_", "a\0b", "*".repeat(300)]) {
    search(query, videos, transcripts);
  }
});
