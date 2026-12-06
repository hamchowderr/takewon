"use client";

import { ToolkitCard } from "@/components/settings/toolkit-card";

import { OperatorOnly } from "./operator-only";

/**
 * Platform Admin, Toolkit Server: the toolkit this copy lends every team, and how runs use
 * it. Hosted customers have no Toolkit page in Settings, so the operator looks after it here.
 */
export function ToolkitServer() {
  return (
    <OperatorOnly>
      <div className="flex flex-col gap-8">
        <div className="flex flex-col gap-1">
          <h1 className="text-2xl font-semibold tracking-tight">Toolkit Server</h1>
          <p className="text-muted-foreground text-sm">
            The toolkit every hosted team runs on, and how runs use it.
          </p>
        </div>
        <ToolkitCard />
      </div>
    </OperatorOnly>
  );
}
