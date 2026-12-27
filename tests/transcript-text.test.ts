import { expect, test } from "vitest";

import { parseTranscript } from "../src/lib/transcript-text";

const SRT = `1
00:00:01,000 --> 00:00:04,000
<i>Welcome</i> back &amp; hello

2
00:00:40,500 --> 00:00:44,000
Chop 3 onions
12

3
01:02:03,000 --> 01:02:05,000
Goodbye
`;
const VTT = `WEBVTT - Some title
Kind: captions

NOTE made by
hand

STYLE
::cue { color: red }

intro
00:01.000 --> 00:04.000 align:start position:0%
<v Anna>Welcome<00:00:02.000><c> back</c>

00:04.000 --> 00:06.000
Welcome back
to the show
`;

test.each([
  [
    SRT,
    [
      [1, "Welcome back & hello"],
      [40, "Chop 3 onions 12"],
      [3723, "Goodbye"],
    ],
  ],
  // Scrolling captions repeat the line before; Windows line endings.
  [
    "\ufeff" + VTT.replaceAll("\n", "\r\n"),
    [[1, "Welcome back to the show"]],
  ],
  // What YouTube Studio exports.
  [
    "0:00:00.599,0:00:04.160\nHello\n\n0:00:31.000,0:00:33.000\nBye",
    [
      [0, "Hello"],
      [31, "Bye"],
    ],
  ],
  // Copied from YouTube's transcript panel.
  [
    "0:00\nHello\n0:04\n4 seconds\nthere\n1:05\n1 minute, 5 seconds\n10 seconds\nlater",
    [
      [0, "Hello there"],
      [65, "10 seconds later"],
    ],
  ],
  [
    "[0:00] Hello\n(1:00:00) - Bye",
    [
      [0, "Hello"],
      [3600, "Bye"],
    ],
  ],
  // Times that aren't positions in the video stay in the text.
  ["Meet at\n10:30 or later", [[null, "Meet at 10:30 or later"]]],
  ["10:30 start\n9:15 before", [[null, "10:30 start 9:15 before"]]],
  // No spaces are added inside Chinese; Hindi has them.
  ["0:00\n今天我们\n0:02\n做饭", [[0, "今天我们做饭"]]],
  ["0:00\nआज हम\n0:02\nखाना", [[0, "आज हम खाना"]]],
  ["nul\0char", [[null, "nul char"]]],
  ["", []],
  ["0:00\n0:01\n", []],
  ["WEBVTT\n\n00:01.000 --> 00:02.000\n\n", []],
])("reads transcript %#", (text, expected) => {
  expect(
    parseTranscript(text).map(({ start, text }) => [start, text]),
  ).toEqual(expected);
});

test("long text is split without losing any", () => {
  const words = Array.from({ length: 500 }, (_, n) => `word${n}`);
  let passages = parseTranscript(words.join(" ")).map(({ text }) => text);
  expect(Math.max(...passages.map((text) => text.length))).toBeLessThan(301);
  expect(passages.join(" ").split(" ")).toEqual(words);

  const chinese = "学".repeat(1000);
  passages = parseTranscript(chinese).map(({ text }) => text);
  expect(Math.max(...passages.map((text) => text.length))).toBeLessThan(301);
  expect(passages.join("")).toBe(chinese);

  const mixed = `short ${"x".repeat(700)} end`;
  passages = parseTranscript(mixed).map(({ text }) => text);
  expect(Math.max(...passages.map((text) => text.length))).toBeLessThan(301);
  expect(passages.join("").replaceAll(" ", "")).toBe(
    mixed.replaceAll(" ", ""),
  );
});
