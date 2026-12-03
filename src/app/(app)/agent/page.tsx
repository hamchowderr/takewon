import type { Metadata } from "next";

import { AgentView } from "@/components/agent-page/agent-view";

export const metadata: Metadata = { title: "Agent" };
export const instant = false;

export default function Page() {
  return <AgentView />;
}
