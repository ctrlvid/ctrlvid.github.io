import type { Metadata } from "next";

import { TranscriptView } from "@/components/transcript-view";

export const metadata: Metadata = { title: "Transcript" };

export default function Page() {
  return <TranscriptView />;
}
