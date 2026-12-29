"use client";

import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import { useMutation, useQuery } from "convex/react";
import { Play } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { PickList } from "@/components/ui/pick-list";
import { errorMessage } from "@/lib/catalog";
import { useActiveTeam } from "@/lib/team-context";

import type { Slot } from "./slot-panel";

/** A workflow in the list stands for its first automation, which starts the chain. */
const WORKFLOW = "workflow:";

/**
 * Runs one of the team's workflows or automations for the project: on the slot's newest
 * file, or for an empty slot, on a file from another of the project's slots, such as the
 * full episode. The run uses the project's client, and its finished files come back into
 * the project's slots.
 */
export function RunOnSlot({ slot, sources }: { slot: Slot; sources: Slot[] }) {
  const team = useActiveTeam();
  const automations = useQuery(api.automations.automations.list, { organizationId: team.id });
  const workflows = useQuery(api.automations.workflows.list, { organizationId: team.id });
  const runOnSlot = useMutation(api.storyboards.projects.runOnSlot);
  const [picked, setPicked] = useState("");
  const [from, setFrom] = useState<string>(sources[0]?._id ?? "");
  const [pending, setPending] = useState(false);
  if (!automations || automations.length === 0) return null;
  const empty = slot.versions === 0;

  const options = [
    ...(workflows ?? []).flatMap((workflow) =>
      workflow.automations[0]
        ? [
            {
              value: `${WORKFLOW}${workflow.automations[0].automationId}`,
              label: `${workflow.name} (workflow)`,
            },
          ]
        : [],
    ),
    ...automations.map((automation) => ({ value: automation._id, label: automation.name })),
  ];

  async function onRun() {
    const choice = options.find((option) => option.value === picked);
    if (!choice) return;
    setPending(true);
    try {
      await runOnSlot({
        deliverableId: slot._id,
        automationId: picked.replace(WORKFLOW, "") as Id<"automations">,
        ...(empty ? { from: from as Id<"deliverables"> } : {}),
      });
      setPicked("");
      toast.success(`${choice.label} is running`, {
        description: "Its finished files come back into this project.",
      });
    } catch (caught) {
      toast.error(errorMessage(caught, "It could not be started."));
    } finally {
      setPending(false);
    }
  }

  if (empty && sources.length === 0) {
    return (
      <section aria-label="Run an automation" className="flex flex-col gap-1">
        <h3 className="text-sm font-semibold">Run an automation to fill it</h3>
        <p className="text-muted-foreground text-xs">
          Put a file in one of this project&apos;s slots first, such as the full episode. Then an
          automation or workflow can start from it and fill this slot.
        </p>
      </section>
    );
  }

  return (
    <section aria-label="Run an automation" className="flex flex-col gap-2">
      <h3 className="text-sm font-semibold">
        {empty ? "Run an automation to fill it" : "Run an automation on it"}
      </h3>
      {empty && (
        <PickList
          aria-label="Start from"
          value={from}
          onChange={setFrom}
          options={sources.map((source) => ({ value: source._id, label: source.label }))}
        />
      )}
      <div className="flex gap-2">
        <PickList
          aria-label="Automation"
          className="min-w-0 flex-1"
          value={picked}
          onChange={setPicked}
          options={[{ value: "", label: "Pick one" }, ...options]}
        />
        <Button variant="outline" disabled={pending || !picked} onClick={() => void onRun()}>
          <Play />
          Run
        </Button>
      </div>
      <p className="text-muted-foreground text-xs">
        Its finished files fill this project&apos;s empty slots.
        {empty ? "" : " One file that fits this slot becomes its next version."}
      </p>
    </section>
  );
}
