import type { Metadata } from "next";

import { AgentServer } from "@/components/admin/agent-server";

export const metadata: Metadata = { title: "Agent Server" };

export default function Page() {
  return <AgentServer />;
}
