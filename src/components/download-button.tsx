"use client";

import { ActionButton } from "@/components/action-button";
import { makeBackup } from "@/lib/backup";
import { markDownloaded } from "@/lib/library";

/** Saves the library as a file. */
export const DownloadButton = () => (
  <ActionButton look="outlined" action={download}>
    Download my library
  </ActionButton>
);

async function download() {
  const file = new Blob([await makeBackup()], { type: "application/json" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(file);
  link.download = `ctrlvid-library-${new Date().toLocaleDateString("sv")}.json`;
  link.click();
  // Some browsers only start reading it a little later.
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
  await markDownloaded();
}
