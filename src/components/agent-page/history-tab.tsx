"use client";

import { api } from "@convex/_generated/api";
import { skillChange, type TeamAgentContent } from "@takewon/automation-core";
import { useMutation, useQuery } from "convex/react";
import { History } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { ItemBadge, LIST_ROW, LIST_ROWS, MetaLine } from "@/components/ui/item-list";
import { Skeleton } from "@/components/ui/skeleton";
import { errorMessage } from "@/lib/catalog";
import { useActiveTeam } from "@/lib/team-context";
import { cn } from "@/lib/utils";

import { count, day, type LoadedAgent } from "./types";

/** Every version the team published; any earlier one can be put back into the draft. */
export function HistoryTab({ agent }: { agent: LoadedAgent }) {
  const team = useActiveTeam();
  const restore = useMutation(api.teamAgent.restore);
  const [open, setOpen] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);

  async function putBack(number: number) {
    setBusy(true);
    try {
      await restore({ organizationId: team.id, number });
      toast.success(`Version ${number} is in the draft. Try it, then publish to use it.`);
    } catch (caught) {
      toast.error(errorMessage(caught, "That version could not be put back. Try again."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <p className="text-muted-foreground text-sm text-pretty">
        Every version your team published. Putting one back fills the draft with it; nothing changes
        for the agent until you publish.
      </p>
      {agent.versions.length === 0 ? (
        <p className={cn(LIST_ROW, "text-muted-foreground text-sm")}>
          Nothing published yet. The agent uses Takewon&apos;s own setup until your team publishes
          its first version.
        </p>
      ) : (
        <ul aria-label="Versions" className={LIST_ROWS}>
          {agent.versions.map((version) => {
            const inUse = version.number === agent.published;
            return (
              <li key={version.number} className={cn(LIST_ROW, "flex flex-col gap-3")}>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                  <History className="text-muted-foreground size-5 shrink-0" aria-hidden="true" />
                  <div className="flex min-w-0 flex-1 basis-56 flex-col gap-0.5">
                    <span className="flex items-center gap-2 font-medium">
                      Version {version.number}
                      {inUse && <ItemBadge>In use</ItemBadge>}
                    </span>
                    <MetaLine>
                      {`${version.byName}, ${day(version.at)}, ${count(version.skills, "skill", "skills")}`}
                      {version.note}
                    </MetaLine>
                  </div>
                  {!inUse && (
                    <div className="flex items-center gap-2">
                      <Button
                        variant="ghost"
                        aria-expanded={open === version.number}
                        onClick={() => setOpen(open === version.number ? null : version.number)}
                      >
                        See What Changed
                      </Button>
                      {agent.canEdit && (
                        <Button
                          variant="secondary"
                          disabled={busy}
                          onClick={() => putBack(version.number)}
                        >
                          Put Back
                        </Button>
                      )}
                    </div>
                  )}
                </div>
                {open === version.number && (
                  <Changes number={version.number} published={agent.published} />
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/** How an earlier version differs from the one in use. */
function Changes({ number, published }: { number: number; published: number | null }) {
  const team = useActiveTeam();
  const older = useQuery(api.teamAgent.version, { organizationId: team.id, number });
  const current = useQuery(
    api.teamAgent.version,
    published ? { organizationId: team.id, number: published } : "skip",
  );
  if (older === undefined || (published && current === undefined)) {
    return <Skeleton className="h-12 w-full" />;
  }
  const lines = differences(older?.content ?? null, current?.content ?? null, published);
  return (
    <ul
      aria-label={`What changed since version ${number}`}
      className="flex flex-col gap-1 pl-8 text-sm"
    >
      {lines.map((line) => (
        <li key={line}>{line}</li>
      ))}
    </ul>
  );
}

/** What putting `older` back would change, compared with the version in use. */
export function differences(
  older: TeamAgentContent | null,
  current: TeamAgentContent | null,
  published: number | null,
): string[] {
  if (!older) return ["That version is no longer kept."];
  const lines: string[] = [];
  const now = current ?? { instructions: "", skills: [] };
  if (older.instructions.trim() !== now.instructions.trim()) {
    lines.push(`Its instructions are different from version ${published ?? "in use"}.`);
  }
  for (const skill of older.skills) {
    const change = skillChange(skill, now);
    if (change === "new") lines.push(`It has ${skill.name}, which the version in use does not.`);
    if (change === "changed") lines.push(`Its ${skill.name} says something different.`);
  }
  for (const skill of now.skills) {
    if (!older.skills.some((s) => s.name === skill.name)) {
      lines.push(`It does not have ${skill.name}.`);
    }
  }
  return lines.length ? lines : ["It says the same as the version in use."];
}
