import type { Metadata } from "next";

import { VideosView } from "@/components/videos-view";

export const metadata: Metadata = { title: "Videos" };

export default function Page() {
  return <VideosView />;
}
