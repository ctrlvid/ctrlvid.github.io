import { formatDuration } from "@/lib/format";

/** Closer together than this, marks can't be told apart. */
const MAX_MARKS = 60;

/** A video's length as a line, with a mark at every moment that was found. */
export function MomentLine({
  times,
  duration,
  current,
  href,
  onPick,
}: {
  times: number[];
  duration: number;
  /** The moment shown elsewhere, which stands out. */
  current?: number | null;
  /** Where a mark leads, or what it does. */
  href?: (time: number) => string;
  onPick?: (time: number) => void;
}) {
  const step = Math.ceil(times.length / MAX_MARKS);
  const shown = [...new Set(times)].filter(
    (time, index) => time === current || index % step === 0,
  );

  return (
    <div className="relative h-6" role="group" aria-label="Moments found">
      <div className="absolute inset-x-0 top-1/2 h-1 -translate-y-1/2 rounded-full bg-line" />
      {shown.map((time) => {
        const place = {
          style: { left: `${Math.min(100, (time / duration) * 100)}%` },
          className:
            "group absolute top-0 flex h-full w-3 -translate-x-1/2 items-center justify-center rounded-xs",
          title: formatDuration(time),
          "aria-label": `${onPick ? "Show" : "Watch from"} ${formatDuration(time)}`,
        };
        const mark = (
          <span
            className={`w-[3px] rounded-full bg-accent transition-[height] group-hover:h-5 ${
              time === current ? "h-5" : "h-3 opacity-70 group-hover:opacity-100"
            }`}
          />
        );
        return onPick ? (
          <button
            key={time}
            type="button"
            aria-pressed={time === current}
            onClick={() => onPick(time)}
            {...place}
          >
            {mark}
          </button>
        ) : (
          <a
            key={time}
            href={href?.(time)}
            target="_blank"
            rel="noreferrer"
            {...place}
          >
            {mark}
          </a>
        );
      })}
    </div>
  );
}
