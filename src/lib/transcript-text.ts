/** Reads transcripts people paste, and cuts them into passages. */

import type { Line, Passage } from "./db";

// Long enough to make sense alone, short enough to point at a moment.
const PASSAGE_LENGTH = 300;
const PASSAGE_SECONDS = 30;

const TIME = String.raw`(?:(\d{1,3}):)?(\d{1,2}):(\d{2})(?:[.,]\d{1,3})?`;
// "00:01:02,000 --> 00:01:05,000" in .srt and .vtt files, or
// "0:01:02.000,0:01:05.000" in the .sbv files YouTube Studio exports.
const CUE = new RegExp(`^${TIME}\\s*(?:-->|,)\\s*${TIME}(?:\\s.*)?$`);
// "1:02", "[1:02]" or "1:02 some words", as copied from YouTube.
const STAMP = new RegExp(`^[[(]?${TIME}[\\])]?(?:\\s*[-–—:]\\s+|\\s+|$)(.*)$`);
// Read aloud by screen readers, and copied along with the time.
const SPOKEN_TIME =
  /^\d+ (?:hour|minute|second)s?(?:,? \d+ (?:minute|second)s?)*$/;
const VTT_BLOCK = /^(?:WEBVTT|NOTE|STYLE|REGION)\b/;
const TAG = /<\/?[a-zA-Z][^<>]*>|<[\d:.]+>/g;
// Chinese and Japanese, which don't put spaces between words.
const UNSPACED = /[\u2e80-\u9fff\uf900-\ufaff\uff00-\uffef]/;
const LINE_ENDS = /\r\n|[\n\r\v\f\u0085\u2028\u2029]/;

const flatten = (text: string) => text.trim().replace(/\s+/g, " ");

/** Read a subtitle file, or text pasted with or without times. */
export function parseTranscript(text: string): Passage[] {
  const lines = text
    .replace(/^\ufeff/, "")
    .replaceAll("\0", " ")
    .split(LINE_ENDS)
    .map(flatten);
  return groupLines(
    lines.some((line) => CUE.test(line))
      ? readSubtitles(lines)
      : readPasted(lines),
  );
}

function readSubtitles(lines: string[]): Line[] {
  const found: Line[] = [];
  let start: number | null = null;
  let previous = "";

  lines.forEach((line, index) => {
    const cue = CUE.exec(line);
    if (cue) {
      start = seconds(cue);
      return;
    }

    const afterBlank = !lines[index - 1];
    // Before the first time is a header, and right above any other time is
    // the number or name of that subtitle.
    const named = afterBlank && CUE.test(lines[index + 1] ?? "");
    if (start === null || named) return;

    // A comment or style block lasts until the next blank line.
    if (VTT_BLOCK.test(line) && afterBlank) {
      start = null;
      return;
    }

    const words = flatten(unescapeHtml(line.replace(TAG, "")));
    // Automatic captions scroll, repeating each line in the next cue.
    if (words && words !== previous) {
      found.push([start, words]);
      previous = words;
    }
  });

  return found;
}

function readPasted(lines: string[]): Line[] {
  const stamps = lines.map((line) => STAMP.exec(line));
  const times = stamps.filter((stamp) => stamp !== null).map(seconds);

  // A lone "10:30" is more likely part of what someone wrote.
  if (
    times.length < 2 ||
    times.some((time, index) => time < (times[index - 1] ?? 0))
  ) {
    return lines.filter(Boolean).map((line) => [null, line]);
  }

  const found: Line[] = [];
  let start: number | null = null;
  let afterStamp = false;

  lines.forEach((line, index) => {
    const stamp = stamps[index];
    let words = line;
    if (stamp) {
      start = seconds(stamp);
      words = stamp[4];
      afterStamp = !words;
    } else if (words) {
      if (afterStamp && SPOKEN_TIME.test(words)) words = "";
      afterStamp = false;
    }
    if (words) found.push([start, words]);
  });

  return found;
}

const seconds = ([, hours, minutes, rest]: RegExpExecArray) =>
  (Number(hours ?? 0) * 60 + Number(minutes)) * 60 + Number(rest);

const ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  lrm: "",
  rlm: "",
};

function unescapeHtml(text: string) {
  return text.replace(
    /&(?:#(\d{1,7})|#x([\da-f]{1,6})|([a-z]+));/gi,
    (whole, decimal, hex, name) => {
      if (name) return ENTITIES[name.toLowerCase()] ?? whole;
      const code = decimal ? Number(decimal) : parseInt(hex, 16);
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
    },
  );
}

/** Join short lines, and split long ones, into passages. */
export function groupLines(lines: Line[]): Passage[] {
  const passages: Passage[] = [];
  let start: number | null = null;
  let text = "";

  for (const [lineStart, line] of lines) {
    // Chinese says twice as much per character.
    const limit = UNSPACED.test(line) ? PASSAGE_LENGTH / 2 : PASSAGE_LENGTH;

    for (const part of wrap(line, limit)) {
      const full = text.length + part.length > limit;
      const late =
        lineStart !== null &&
        start !== null &&
        lineStart - start >= PASSAGE_SECONDS;

      if (text && (full || late)) {
        passages.push({ start, text });
        text = "";
      }
      if (text) {
        const unspaced = UNSPACED.test(text.at(-1)!) && UNSPACED.test(part[0]);
        text += (unspaced ? "" : " ") + part;
      } else {
        start = lineStart;
        text = part;
      }
    }
  }

  if (text) passages.push({ start, text });
  return passages;
}

/** Cut text between words, or within one that's longer than a whole part. */
function wrap(text: string, limit: number): string[] {
  const parts: string[] = [];
  let part = "";

  for (let word of text.split(/\s+/).filter(Boolean)) {
    if (part && part.length + 1 + word.length > limit) {
      if (word.length <= limit) {
        parts.push(part);
        part = "";
      } else {
        const room = limit - part.length - 1;
        if (room > 0) part += ` ${word.slice(0, room)}`;
        parts.push(part);
        part = "";
        word = word.slice(Math.max(room, 0));
      }
    }
    while (word.length > limit) {
      parts.push(word.slice(0, limit));
      word = word.slice(limit);
    }
    if (word) part += (part ? " " : "") + word;
  }

  if (part) parts.push(part);
  return parts;
}
