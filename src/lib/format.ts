const compact = new Intl.NumberFormat("en", { notation: "compact" });
const date = new Intl.DateTimeFormat("en", {
  dateStyle: "medium",
  timeZone: "UTC",
});
const localTime = new Intl.DateTimeFormat("en", {
  dateStyle: "medium",
  timeStyle: "short",
});

export function formatDuration(totalSeconds: number) {
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = String(Math.floor(totalSeconds % 60)).padStart(2, "0");
  return hours
    ? `${hours}:${String(minutes).padStart(2, "0")}:${seconds}`
    : `${minutes}:${seconds}`;
}

/** A video's page on YouTube, starting at a moment if one is given. */
export const watchUrl = (id: string, seconds?: number | null) =>
  `https://www.youtube.com/watch?v=${id}${seconds ? `&t=${Math.floor(seconds)}s` : ""}`;

export const formatCount = (count: number) => compact.format(count);

export const formatViews = (views: number) =>
  `${compact.format(views)} ${views === 1 ? "view" : "views"}`;

export const formatDate = (iso: string) => date.format(new Date(iso));

export const formatTime = (time: number) => localTime.format(time);

export const plural = (count: number, noun: string) =>
  `${count.toLocaleString("en")} ${noun}${count === 1 ? "" : "s"}`;
