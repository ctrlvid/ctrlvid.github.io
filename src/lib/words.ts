/** Finds words in text: whole ones, beginnings, and other English forms. */

const MAX_TERMS = 12;
const SNIPPET_LENGTH = 180;

// Ignored when there are other words, so questions can be typed naturally.
const STOP_WORDS = new Set(
  (
    "a about an and are as at be by can did do does for from has have how i " +
    "in is it me my of on or say said says that the they this to was were " +
    "what when where which who why with you your video videos"
  ).split(" "),
);

/** Split a query into the distinct words to look for. */
export function splitTerms(query: string): string[] {
  const words = query
    .toLowerCase()
    // Punctuation such as ？ and 「, which Chinese puts between words without
    // any spaces. ASCII marks can be part of a name, like C++ or Node.js, and
    // a curly apostrophe part of a word.
    .replace(/(?![\x00-\x7f‘’])[\p{P}～｜]/gu, " ")
    .split(/\s+/)
    .map((word) =>
      word.replace(/^["'‘’`.,!?;:()[\]{}]+|["'‘’`.,!?;:()[\]{}]+$/g, ""),
    )
    .filter((word) => /[\p{L}\p{N}_]/u.test(word));
  const terms = [...new Set(words)];
  const meaningful = terms.filter((term) => !STOP_WORDS.has(term));
  return (meaningful.length > 0 ? meaningful : terms).slice(0, MAX_TERMS);
}

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const BEFORE = String.raw`(?<![\p{L}\p{N}])`;
const AFTER = String.raw`(?![\p{L}\p{N}])`;
const ENDINGS = "(?:e|es|ed|er|ers|ing|ings|s|y|ies|ied)?";

/** A pattern for a word, as part of a larger one. */
function source(term: string): string {
  const escaped = escape(term);
  // Chinese and Japanese have no spaces, so words sit inside longer runs.
  // Names like C++ don't start or end like a word does.
  if (/[^\x00-\x7f]/.test(term)) return escaped;
  if (!/^\w.*\w$|^\w$/.test(term)) return BEFORE + escaped;
  // Beginnings of one or two letters would match far too much: "ai" isn't
  // in "aim".
  if (term.length < 3) return BEFORE + escaped + AFTER;

  const stem = stemOf(term);
  return stem === null
    ? BEFORE + escaped
    : `${BEFORE}(?:${escaped}|${escape(stem)}${ENDINGS}${AFTER})`;
}

/** What "saving", "saves" and "saved" share, if a word has such an ending. */
function stemOf(term: string): string | null {
  if (!/^[a-z]+$/.test(term)) return null;
  const stem = term.replace(/(?:ies|ied|ings?|e[ds]|ers?|s|e|y)$/, "");
  if (stem.length < 3 || !/[aeiouy]/.test(stem)) return null;
  // "running" and "runs"
  return stem.replace(/([bdgmnprt])\1$/, "$1");
}

/** Tells whether a word, or another form of it, is in a text. */
export const matcher = (term: string) => new RegExp(source(term), "iu");

/** For marking all of the words in a text. */
export const highlighter = (terms: string[]) =>
  new RegExp(`(${terms.map(source).join("|")})`, "giu");

/** Cut out the part of a text around the first matching word. */
export function makeSnippet(text: string, terms: string[]): string | null {
  const flat = text.trim().replace(/\s+/g, " ");
  const match = new RegExp(terms.map(source).join("|"), "iu").exec(flat);
  if (!match) return null;

  const matchEnd = match.index + match[0].length;
  let start = Math.max(0, match.index - SNIPPET_LENGTH / 3);
  let end = start + SNIPPET_LENGTH;

  // Don't start or end in the middle of a word, where there are spaces.
  if (start > 0) {
    const space = flat.indexOf(" ", start);
    if (space !== -1 && space < match.index) start = space + 1;
  }
  if (end < flat.length) {
    const space = flat.lastIndexOf(" ", end);
    if (space >= matchEnd) end = space;
  }

  return (
    (start > 0 ? "…" : "") +
    flat.slice(start, end) +
    (end < flat.length ? "…" : "")
  );
}

/** Replace a word with the closest one there is, if it's likely a typo. */
export function closestWord(term: string, texts: string[]): string {
  if (term.length < 4) return term;

  const counts = new Map<string, number>();
  for (const text of texts) {
    for (const word of text.toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) ?? []) {
      // Typos rarely hit the first letter: "looking" isn't "cooking".
      if (word[0] === term[0] && Math.abs(word.length - term.length) <= 2) {
        counts.set(word, (counts.get(word) ?? 0) + 1);
      }
    }
  }

  const sorted = (word: string) => [...word].sort().join("");
  let best: { word: string; edits: number; count: number } | undefined;
  for (const [word, count] of counts) {
    const edits = distance(word, term);
    // In short words two edits change the meaning ("music", "magic"), unless
    // they only swap letters ("pyhton", "python").
    const close =
      edits <= 1 ||
      (edits === 2 && (term.length >= 7 || sorted(word) === sorted(term)));
    if (
      close &&
      (!best ||
        edits < best.edits ||
        (edits === best.edits && count > best.count))
    ) {
      best = { word, edits, count };
    }
  }
  return best?.word ?? term;
}

/** How many letters to add, remove or change to turn one into the other. */
function distance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) {
      next[j] = Math.min(
        row[j] + 1,
        next[j - 1] + 1,
        row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    }
    row = next;
  }
  return row[b.length];
}
