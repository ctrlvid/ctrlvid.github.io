/** A made-up library for trying the search on the front page. */

import type { Transcript, Video } from "./db";

const example = (
  id: string,
  title: string,
  channelTitle: string,
  durationSeconds: number,
  said: [number, string][],
): { video: Video; transcript: Transcript } => ({
  video: {
    id,
    title,
    channelTitle,
    durationSeconds,
    description: "",
    thumbnailUrl: null,
    publishedAt: null,
    viewCount: null,
    available: true,
    isMusic: false,
    savedAt: 0,
    checkedAt: 0,
  },
  transcript: {
    videoId: id,
    byAi: true,
    passages: said.map(([start, text]) => ({ start, text })),
  },
});

const EXAMPLES = [
  example("seasoning", "Season food like you mean it", "Small Kitchen", 862, [
    [24, "Most home cooking isn’t missing a secret spice. It’s missing salt, and it’s missing it early."],
    [118, "Salt the water before the pasta goes in. Afterwards, the salt only sits on the outside."],
    [247, "If it tastes flat but salty enough, stop. What you want now is lemon or vinegar, not more salt."],
    [391, "A tiny pinch of salt in bitter coffee works too. You won’t taste it, the coffee just gets rounder."],
    [540, "Garlic goes in late. Burnt garlic is bitter, and nothing you add afterwards hides it."],
    [705, "Taste, change one thing, taste again. That’s the whole habit."],
  ]),
  example("budgeting", "A budget that survives real life", "Plain Money", 1325, [
    [41, "The first budget I made lasted nine days, because I’d planned for a person who doesn’t exist."],
    [203, "Everyone tells you to give up the coffee. Fine, but rent and the car are where the money is."],
    [388, "Pay the savings account first, on the day you’re paid, before you can get used to having it."],
    [655, "Give yourself an amount you never have to explain. Mine goes on coffee and second-hand books."],
    [902, "Once a year, call about every contract you have. An hour of that beats a month of skipping lunch."],
    [1190, "When it goes wrong, and it will, start again on Monday. The habit matters more than the numbers."],
  ]),
  example("sleeping", "Why you wake up at 3 a.m.", "Body Clock", 1908, [
    [67, "Waking up at night is normal. Lying there working out how little sleep you’ll get is the problem."],
    [312, "Half of the caffeine from a coffee at three in the afternoon is still there at eight or nine."],
    [486, "So before you buy a new mattress, move your last coffee to noon for two weeks. It’s free."],
    [840, "Alcohol helps you fall asleep, and then wakes you up in the second half of the night."],
    [1265, "Get up at the same time every day. It’s the one habit that pulls all the others along."],
    [1622, "If you’ve been awake for twenty minutes, leave the bed. Read something dull until you’re tired."],
  ]),
];

export const exampleVideos = EXAMPLES.map(({ video }) => video);
export const exampleTranscripts = EXAMPLES.map(({ transcript }) => transcript);
