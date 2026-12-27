/**
 * Searches the library, all within this browser.
 *
 * Every word has to be in a video's title, description, channel name or
 * transcript. If nothing has them all, misspelled words are corrected.
 */

import type { Passage, Transcript, Video } from "./db";
import { closestWord, makeSnippet, matcher, splitTerms } from "./words";

export type Sort = "relevance" | "newest" | "views";

export type Moment = { start: number | null; snippet: string };

export type Hit = {
  video: Video;
  /** Part of the description, if the title doesn't say it all. */
  snippet: string | null;
  /** The best moment in the transcript. */
  spoken: Moment | null;
  /** The times of all matching moments, for showing them on a line. */
  times: number[];
};

export type Results = {
  terms: string[];
  /** What was searched for instead, if the query looked misspelled. */
  corrected: string | null;
  hits: Hit[];
};

type Found = {
  video: Video;
  /** For each word, whether it's in these. */
  inTitle: boolean[];
  inChannel: boolean[];
  inDescription: boolean[];
  /** Passages with at least one of the words, and how many they have. */
  passages: { passage: Passage; words: number }[];
};

export function search(
  query: string,
  videos: Video[],
  transcripts: Transcript[],
  sort: Sort = "relevance",
): Results {
  let terms = splitTerms(query);
  if (terms.length === 0) return { terms, corrected: null, hits: [] };

  const spoken = new Map(transcripts.map((t) => [t.videoId, t.passages]));
  let found = findAll(terms, videos, spoken);
  let corrected: string | null = null;

  if (found.length === 0) {
    const texts = videos.flatMap((v) => [v.title, v.channelTitle]);
    const better = terms.map((term) =>
      findAll([term], videos, spoken).length > 0
        ? term
        : closestWord(term, texts),
    );
    if (better.join(" ") !== terms.join(" ")) {
      found = findAll(better, videos, spoken);
      if (found.length > 0) {
        terms = better;
        corrected = better.join(" ");
      }
    }
  }

  const newest = (a: Found, b: Found) =>
    (b.video.publishedAt ?? "").localeCompare(a.video.publishedAt ?? "");
  const order = {
    relevance: (a: Found, b: Found) =>
      score(b, terms) - score(a, terms) || newest(a, b),
    newest,
    views: (a: Found, b: Found) =>
      (b.video.viewCount ?? -1) - (a.video.viewCount ?? -1) || newest(a, b),
  }[sort];

  return {
    terms,
    corrected,
    hits: found.sort(order).map((item) => describe(item, terms)),
  };
}

function findAll(
  terms: string[],
  videos: Video[],
  spoken: Map<string, Passage[]>,
): Found[] {
  const patterns = terms.map(matcher);
  const found: Found[] = [];

  for (const video of videos) {
    const has = (text: string) => patterns.map((p) => p.test(text));
    const inTitle = has(video.title);
    const inChannel = has(video.channelTitle);
    const inDescription = has(video.description);
    const said = terms.map(() => false);
    const passages = [];

    for (const passage of spoken.get(video.id) ?? []) {
      let words = 0;
      patterns.forEach((pattern, index) => {
        if (pattern.test(passage.text)) {
          words++;
          said[index] = true;
        }
      });
      if (words > 0) passages.push({ passage, words });
    }

    const all = terms.every(
      (_, index) =>
        inTitle[index] ||
        inChannel[index] ||
        inDescription[index] ||
        said[index],
    );
    if (all) found.push({ video, inTitle, inChannel, inDescription, passages });
  }

  return found;
}

const count = (list: boolean[]) => list.filter(Boolean).length;

/**
 * Prefer words in the title, and most of all the exact phrase.
 *
 * Long transcripts contain most words somewhere, so those only count for a
 * little, and more when they're said close together.
 */
function score(item: Found, terms: string[]): number {
  const phrase = item.video.title.toLowerCase().includes(terms.join(" "));
  return (
    (phrase ? 1 : 0) +
    (count(item.inTitle) +
      0.2 * count(item.inChannel) +
      0.1 * count(item.inDescription) +
      0.1 * mostTogether(item)) /
      terms.length
  );
}

const mostTogether = (item: Found) =>
  item.passages.reduce((most, { words }) => Math.max(most, words), 0);

function describe(item: Found, terms: string[]): Hit {
  const { video, passages } = item;
  const most = mostTogether(item);
  const together = passages.filter(({ words }) => words === most);
  const best = together[0]?.passage;
  return {
    video,
    // The title speaks for itself when that's where the match is.
    snippet:
      count(item.inTitle) > 0 ? null : makeSnippet(video.description, terms),
    spoken: best
      ? {
          start: best.start,
          snippet: makeSnippet(best.text, terms) ?? best.text,
        }
      : null,
    times: together
      .map(({ passage }) => passage.start)
      .filter((start) => start !== null),
  };
}
