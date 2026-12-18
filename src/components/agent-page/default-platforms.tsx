"use client";

import { api } from "@convex/_generated/api";
import { PLATFORMS } from "@takewon/automation-core";
import { useMutation, useQuery } from "convex/react";
import type { OptimisticLocalStore } from "convex/browser";
import type { FunctionArgs } from "convex/server";
import { Check } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { errorMessage } from "@/lib/catalog";
import { useActiveTeam } from "@/lib/team-context";
import { cn } from "@/lib/utils";

/**
 * The platforms the agent makes clips for when nobody says where they are going, so it
 * need not ask. Part of what the agent knows about the team, so it sits in Knowledge.
 * Each tick is saved at once.
 */
export function DefaultPlatforms() {
  const team = useActiveTeam();
  const settings = useQuery(api.team.teamSettings.get, { organizationId: team.id });
  const setAgent = useMutation(api.team.teamSettings.setAgent).withOptimisticUpdate(
    setAgentLocally,
  );
  // Ticks still on their way to the server, and whether any were made on this visit, so
  // the page can say when they are all kept.
  const [saving, setSaving] = useState(0);
  const [changed, setChanged] = useState(false);

  if (!settings) return null;
  const agent = settings.agent;
  const canEdit = settings.canEdit;
  const chosen = agent.platforms;

  async function toggle(name: string) {
    const on = chosen.includes(name);
    // Kept in the order the platforms are listed, so the agent is told them the same way.
    const platforms = PLATFORMS.map((platform) => platform.name as string).filter((other) =>
      other === name ? !on : chosen.includes(other),
    );
    setChanged(true);
    setSaving((count) => count + 1);
    try {
      await setAgent({ organizationId: team.id, agent: { ...agent, platforms } });
    } catch (caught) {
      toast.error(errorMessage(caught, "The platforms could not be saved. Try again."));
    } finally {
      setSaving((count) => count - 1);
    }
  }

  return (
    <section className="flex flex-col gap-3" aria-labelledby="default-platforms">
      <div className="flex flex-col gap-1">
        <h2 id="default-platforms" className="text-sm font-medium">
          Where clips go
        </h2>
        <p className="text-muted-foreground text-sm text-pretty">
          When an automation makes clips and nobody says where they are going, the agent makes them
          for these instead of asking. With none ticked, it always asks.
          {!canEdit && " Only a team owner or admin can change this."}
        </p>
        <p role="status" className="text-muted-foreground text-xs">
          {saving > 0 ? "Saving…" : changed ? "Saved." : ""}
        </p>
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {PLATFORMS.map((platform) => {
          const on = chosen.includes(platform.name);
          return (
            <button
              key={platform.name}
              type="button"
              role="checkbox"
              aria-checked={on}
              disabled={!canEdit}
              onClick={() => toggle(platform.name)}
              className={cn(
                "bg-surface hover:bg-muted focus-visible:ring-ring/50 flex items-center gap-2 rounded-lg px-2.5 py-2 text-left text-sm font-medium outline-none transition-colors focus-visible:ring-3 disabled:pointer-events-none disabled:opacity-60",
                on && "bg-primary/10 hover:bg-primary/15",
              )}
            >
              <span
                aria-hidden="true"
                className={cn(
                  "flex size-4 shrink-0 items-center justify-center rounded-[4px] border",
                  on
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-muted-foreground/60",
                )}
              >
                {on && <Check className="size-3" />}
              </span>
              <span className="leading-tight">{platform.name}</span>
            </button>
          );
        })}
      </div>
    </section>
  );
}

/** Moves the ticks before the server answers; Convex puts them back if the save fails. */
function setAgentLocally(
  store: OptimisticLocalStore,
  args: FunctionArgs<typeof api.team.teamSettings.setAgent>,
) {
  const query = { organizationId: args.organizationId };
  const current = store.getQuery(api.team.teamSettings.get, query);
  if (!current) return;
  store.setQuery(api.team.teamSettings.get, query, {
    ...current,
    agent: { ...current.agent, platforms: args.agent.platforms },
  });
}
