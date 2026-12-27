import type { Metadata } from "next";

import { ChannelsView } from "@/components/channels-view";

export const metadata: Metadata = { title: "Channels" };

export default function Page() {
  return <ChannelsView />;
}
