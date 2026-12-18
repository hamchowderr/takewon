"use client";

import { ToolkitCard } from "@/components/settings/toolkit-card";

import { AgentServer } from "./agent-server";
import { OperatorOnly } from "./operator-only";

/**
 * Platform Admin, Servers: the agent server and the toolkit this copy lends every team, on one
 * page. Hosted customers have no Toolkit page in Settings, so the operator looks after both here.
 */
export function Servers() {
  return (
    <OperatorOnly>
      <div className="flex flex-col gap-10">
        <div className="flex flex-col gap-1">
          <h1 className="text-2xl font-semibold tracking-tight">Servers</h1>
          <p className="text-muted-foreground text-sm">
            The agent server and the toolkit every hosted team runs on.
          </p>
        </div>
        <AgentServer />
        <section aria-labelledby="toolkit-server" className="flex flex-col gap-4">
          <div className="flex flex-col gap-1">
            <h2 id="toolkit-server" className="text-lg font-semibold tracking-tight">
              Toolkit Server
            </h2>
            <p className="text-muted-foreground text-sm">How runs use the toolkit.</p>
          </div>
          <ToolkitCard />
        </section>
      </div>
    </OperatorOnly>
  );
}
