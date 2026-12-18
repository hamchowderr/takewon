"use client";

import { api } from "@convex/_generated/api";
import type { TeamSkill } from "@takewon/automation-core";
import { useMutation } from "convex/react";
import { MessageCircle, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { errorMessage } from "@/lib/catalog";
import { useActiveTeam } from "@/lib/team-context";

import type { TryFocus } from "./try-it-panel";
import { day } from "./types";

import { BackTo, ChangeMark, checkWords, Findings } from "./skills-parts";

/** Where a skill came from, who made it and what the check said. */
function origin(skill: TeamSkill, checking: boolean): string {
  const source = skill.source;
  const check = checkWords(skill.check, checking);
  if (source?.kind === "library") {
    return `From ${source.repo ?? "the library"} on skills.sh, added by ${source.byName || "someone on the team"}, ${day(source.at)} · ${check}`;
  }
  if (source?.kind === "chat") {
    return `Made by takewon from a chat with ${source.byName}, ${day(source.at)} · ${check}`;
  }
  return check.charAt(0).toUpperCase() + check.slice(1);
}

export function OneSkill({
  skill,
  change,
  checking,
  canEdit,
  onBack,
  onFocus,
}: {
  skill: TeamSkill;
  change: "new" | "changed" | null;
  checking: boolean;
  canEdit: boolean;
  onBack: () => void;
  onFocus: (focus: TryFocus) => void;
}) {
  const team = useActiveTeam();
  const remove = useMutation(api.agent.teamAgent.removeSkill);
  const accept = useMutation(api.agent.teamAgent.acceptWarnings);
  const [busy, setBusy] = useState(false);
  const needsAccepting = skill.check?.level === "warnings" && !skill.accepted && !checking;

  async function run(work: () => Promise<unknown>, done: string, failed: string) {
    setBusy(true);
    try {
      await work();
      toast.success(done);
      return true;
    } catch (caught) {
      toast.error(errorMessage(caught, failed));
      return false;
    } finally {
      setBusy(false);
    }
  }

  return (
    <article className="flex flex-col gap-6" aria-label={skill.name}>
      <BackTo label="Skills" onBack={onBack} />
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-0.5">
          <h2 className="font-medium">{skill.name}</h2>
          <p className="text-muted-foreground text-sm text-pretty">{origin(skill, checking)}</p>
        </div>
        <ChangeMark change={change} />
      </div>

      <section className="flex flex-col gap-1.5">
        <h3 className="text-sm font-medium">When It Is Used</h3>
        <p className="text-sm whitespace-pre-wrap">{skill.description}</p>
      </section>
      <section className="flex flex-col gap-1.5">
        <h3 className="text-sm font-medium">What It Does</h3>
        <p className="text-sm whitespace-pre-wrap">{skill.instructions}</p>
      </section>
      {(skill.references?.length ?? 0) > 0 && (
        <section className="flex flex-col gap-1.5">
          <h3 className="text-sm font-medium">Pages It Brings</h3>
          <ul className="text-muted-foreground text-sm">
            {skill.references?.map((ref) => (
              <li key={ref.path}>{ref.path}</li>
            ))}
          </ul>
        </section>
      )}
      {skill.license && <p className="text-muted-foreground text-sm">Licence: {skill.license}</p>}

      {skill.check && !checking && skill.check.level !== "passed" && (
        <Findings check={skill.check} />
      )}

      {canEdit && (
        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap items-center gap-2">
            {needsAccepting && (
              <Button
                disabled={busy}
                onClick={() =>
                  run(
                    () => accept({ organizationId: team.id, name: skill.name }),
                    "Warnings accepted. It can be published now.",
                    "The warnings could not be accepted. Try again.",
                  )
                }
              >
                Accept Warnings
              </Button>
            )}
            <Button
              variant="secondary"
              onClick={() => onFocus({ kind: "change", skill: skill.name })}
            >
              <MessageCircle />
              Ask takewon To Change It
            </Button>
            <Button
              variant="ghost"
              disabled={busy}
              onClick={async () => {
                const done = await run(
                  () => remove({ organizationId: team.id, name: skill.name }),
                  `${skill.name} is out of the draft.`,
                  "It could not be removed. Try again.",
                );
                if (done) onBack();
              }}
            >
              <Trash2 />
              Remove
            </Button>
          </div>
          <p className="text-muted-foreground text-sm text-pretty">
            Nobody writes skills by hand. Tell takewon what to change in the chat on the right; it
            updates the draft, the check runs again, and you try it before publishing.
          </p>
        </div>
      )}
    </article>
  );
}
