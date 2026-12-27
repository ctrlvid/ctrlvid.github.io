"use client";

import { useState } from "react";

import { ActionButton } from "@/components/action-button";

/** Asks once more before removing something. */
export function RemoveButton({
  title,
  verb = "Remove",
  note,
  action,
}: {
  title: string;
  verb?: "Remove" | "Delete" | "Unfollow";
  /** What else goes or stays, shown while asking to confirm. */
  note?: string;
  action: () => Promise<unknown>;
}) {
  const [confirming, setConfirming] = useState(false);

  if (!confirming) {
    return (
      <button
        type="button"
        onClick={() => setConfirming(true)}
        aria-label={`${verb} ${title}`}
        className="rounded px-1.5 py-1 text-sm text-muted hover:underline"
      >
        {verb}
      </button>
    );
  }

  return (
    <span className="flex flex-wrap items-center gap-1">
      {note && <span className="px-1.5 text-sm text-muted">{note}</span>}
      <span className="text-danger">
        <ActionButton
          action={action}
          label={`Yes, ${verb.toLowerCase()} ${title}`}
        >
          Yes, {verb.toLowerCase()}
        </ActionButton>
      </span>
      <button
        type="button"
        autoFocus
        onClick={() => setConfirming(false)}
        className="rounded px-1.5 py-1 text-sm text-muted hover:underline"
      >
        Keep
      </button>
    </span>
  );
}
