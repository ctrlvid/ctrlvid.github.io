/** Follows YouTube channels, and looks for their new videos. */

import { type Channel, changed, database, getKeys } from "./db";
import { explain, Problem } from "./problem";
import {
  fetchChannel,
  fetchUploads,
  type FoundChannel,
  readChannel,
  searchChannels,
} from "./youtube";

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

export type Search = {
  channels: FoundChannel[];
  /** Links that lead nowhere. */
  problems: string[];
};

/** Find channels by name, or by links and @names, one or many. */
export async function findChannels(wanted: string): Promise<Search> {
  const text = wanted.trim();
  if (!text) {
    throw new Problem("Type a channel's name, or paste its link.", "empty");
  }

  const parts = [...new Set(text.split(/[\s,]+/).filter(Boolean))];
  const refs = parts.map((link) => ({ link, ref: readChannel(link) }));
  const key = await youtubeKey();

  // A name can have several words, so only links and @names are taken apart.
  if (refs.some(({ ref }) => ref === null)) {
    if (/^https?:\/\/|^(?:www\.)?youtu/i.test(text)) {
      throw new Problem(
        "That isn't a link to a YouTube channel. Type the channel's name instead.",
        "not_a_channel",
      );
    }
    const words = text.slice(0, 100);
    return { channels: await searchChannels(key, words), problems: [] };
  }
  if (refs.length > MAX_LINKS) {
    throw new Problem(
      `That's ${refs.length} channels. Look up to ${MAX_LINKS} at a time.`,
      "too_many",
    );
  }

  const result: Search = { channels: [], problems: [] };
  for (const { link, ref } of refs) {
    const found = await fetchChannel(key, ref!);
    if (!found) {
      result.problems.push(`${link}: no such channel. Try its name.`);
    } else if (!result.channels.some(({ id }) => id === found.id)) {
      result.channels.push(found);
    }
  }
  return result;
}

/** Follow a channel. Its videos aren't saved to the library. */
export async function followChannel({
  id,
  title,
  thumbnailUrl,
  uploadsId,
}: FoundChannel) {
  const key = await youtubeKey();
  const db = await database();
  if (await db.getKey("channels", id)) return;

  const uploads = await fetchUploads(key, uploadsId);
  const now = Date.now();
  await db.put("channels", {
    id,
    title,
    thumbnailUrl,
    uploadsId,
    ...uploads,
    checkedAt: now,
    problem: null,
    seenAt: now,
  });
  changed();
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
