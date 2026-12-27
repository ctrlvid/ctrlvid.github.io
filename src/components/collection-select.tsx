import type { CollectionView } from "@/lib/store";

/** Chooses between all videos and one collection. */
export function CollectionSelect({
  collections,
  value,
  onChange,
}: {
  collections: CollectionView[];
  /** Empty for all videos. */
  value: string;
  onChange: (id: string) => void;
}) {
  if (collections.length === 0) return null;

  return (
    <label className="flex min-w-0 items-center gap-2">
      Look in
      <select
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="min-w-0 max-w-60 rounded-md border border-line bg-panel px-2 py-1.5"
      >
        <option value="">All videos</option>
        {collections.map(({ id, name }) => (
          <option key={id} value={id}>
            {name}
          </option>
        ))}
      </select>
    </label>
  );
}
