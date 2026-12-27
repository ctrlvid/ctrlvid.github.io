/** Follows YouTube channels, and looks for their new videos. */

import { type Channel, changed, database, getKeys } from "./db";
import { explain, Problem } from "./problem";
import { fetchChannel, fetchUploads, readChannel } from "./youtube";

const HOUR = 60 * 60 * 1000;
/** How often to look for new videos while the page is open. */
const CHECK_AFTER = 6 * HOUR;
const MAX_LINKS = 50;

async function youtubeKey(): Promise<string> {
  const { youtube } = await getKeys();
  if (youtube) return youtube;
  throw new Problem(
    "Following channels needs a free YouTube key. Add it in Settings first.",
    "no_key",
  );
}

export type Followed = {
  added: string[];
  already: string[];
  /** What isn't a channel, or can't be found. */
  problems: string[];
};

export async function followChannels(links: string): Promise<Followed> {
  const given = [...new Set(links.split(/[\s,]+/).filter(Boolean))];
  if (given.length === 0) {
    throw new Problem("Paste a channel link or a @name.", "empty");
  }
  if (given.length > MAX_LINKS) {
    throw new Problem(
      `That's ${given.length} channels. Add up to ${MAX_LINKS} at a time.`,
      "too_many",
    );
  }

  const key = await youtubeKey();
  const db = await database();
  const result: Followed = { added: [], already: [], problems: [] };

  for (const link of given) {
    const ref = readChannel(link);
    if (!ref) {
      result.problems.push(`${link}: not a link to a YouTube channel`);
      continue;
    }
    const found = await fetchChannel(key, ref);
    if (!found) {
      result.problems.push(`${link}: no such channel. Try its @name`);
      continue;
    }
    if (await db.getKey("channels", found.id)) {
      if (!result.added.includes(found.title)) {
        result.already.push(found.title);
      }
      continue;
    }
    const uploads = await fetchUploads(key, found.uploadsId);
    const now = Date.now();
    await db.put("channels", {
      ...found,
      ...uploads,
      checkedAt: now,
      problem: null,
      seenAt: now,
    });
    result.added.push(found.title);
    // One by one, so what's done stays if a later one fails.
    changed();
  }

  return result;
}

/** Videos that were saved stay in the library. */
export async function unfollowChannel(id: string) {
  await (await database()).delete("channels", id);
  changed();
}

/** Look for new videos in one channel now. */
export async function checkChannel(id: string) {
  const key = await youtubeKey();
  const channel = await (await database()).get("channels", id);
  if (!channel) return;
  const uploads = await fetchUploads(key, channel.uploadsId);
  await update(id, { ...uploads, checkedAt: Date.now(), problem: null });
}

/** Look in every channel that hasn't been checked for a while. */
export async function checkChannels() {
  const { youtube } = await getKeys();
  if (!youtube) return;

  for (const channel of await (await database()).getAll("channels")) {
    if (channel.checkedAt > Date.now() - CHECK_AFTER) continue;
    try {
      await checkChannel(channel.id);
    } catch (error) {
      await update(channel.id, { problem: explain(error) });
      // The same would happen with all the others.
      if (error instanceof Problem) return;
    }
  }
}

/** Add older videos to the list of one channel. */
export async function loadOlder(id: string) {
  const key = await youtubeKey();
  const channel = await (await database()).get("channels", id);
  if (!channel?.nextPage) return;
  const { videos, nextPage } = await fetchUploads(
    key,
    channel.uploadsId,
    channel.nextPage,
  );
  const known = new Set(channel.videos.map((video) => video.id));
  await update(id, {
    videos: [
      ...channel.videos,
      ...videos.filter((video) => !known.has(video.id)),
    ],
    nextPage,
  });
}

/** Nothing in it is new any more. */
export const markSeen = (id: string) => update(id, { seenAt: Date.now() });

/** Change a channel, unless it's no longer followed. */
async function update(id: string, changes: Partial<Channel>) {
  const tx = (await database()).transaction("channels", "readwrite");
  const channel = await tx.store.get(id);
  if (channel) await tx.store.put({ ...channel, ...changes });
  await tx.done;
  changed();
}

export const isNew = (
  video: { publishedAt: string | null },
  seenAt: number,
) => video.publishedAt !== null && Date.parse(video.publishedAt) > seenAt;
