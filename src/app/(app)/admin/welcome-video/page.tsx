import type { Metadata } from "next";

import { WelcomeVideoAdmin } from "@/components/admin/welcome-video-admin";

export const metadata: Metadata = { title: "Welcome Video" };

export default function Page() {
  return <WelcomeVideoAdmin />;
}
