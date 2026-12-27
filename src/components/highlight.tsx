import { highlighter } from "@/lib/words";

/** Marks search words in text, without ever treating the text as HTML. */
export function Highlight({ text, terms }: { text: string; terms: string[] }) {
  if (terms.length === 0) return text;

  // Splitting on a capture group puts the matches at odd positions.
  return text.split(highlighter(terms)).map((part, index) =>
    index % 2 ? (
      <mark
        key={index}
        className="rounded-xs bg-accent/25 text-inherit [text-decoration:inherit]"
      >
        {part}
      </mark>
    ) : (
      part
    ),
  );
}
