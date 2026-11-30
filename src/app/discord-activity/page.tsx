import type { Metadata } from "next";

import { DiscordActivity } from "@/components/uploads/discord-activity";

// The upload page as Takewon's Discord Activity. Discord opens it inside itself when
// someone presses "Choose files" on the upload message; it signs them in with Discord.
export const metadata: Metadata = { title: "Send files", robots: { index: false, follow: false } };

export default function Page() {
  return <DiscordActivity />;
}
