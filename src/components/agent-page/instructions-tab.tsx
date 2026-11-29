"use client";

import { api } from "@convex/_generated/api";
import { MAX_TEAM_INSTRUCTIONS_CHARS } from "@takewon/automation-core";
import { useMutation } from "convex/react";
import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { errorMessage } from "@/lib/catalog";
import { useActiveTeam } from "@/lib/team-context";

import type { LoadedAgent } from "./types";

/** What the team's agent should always or never do: saved into the draft. */
export function InstructionsTab({ agent }: { agent: LoadedAgent }) {
  const team = useActiveTeam();
  const save = useMutation(api.teamAgent.saveInstructions);
  const [typed, setTyped] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const shown = typed ?? agent.content.instructions;
  const changed = typed !== null && typed.trim() !== agent.content.instructions.trim();

  async function onSave() {
    setSaving(true);
    try {
      await save({ organizationId: team.id, instructions: shown });
      setTyped(null);
      toast.success("Saved to the draft. Try it on the right, then publish.");
    } catch (caught) {
      toast.error(errorMessage(caught, "The instructions could not be saved. Try again."));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="flex flex-col gap-2">
      <label htmlFor="agent-instructions" className="text-sm font-medium">
        Instructions
      </label>
      <Textarea
        id="agent-instructions"
        value={shown}
        readOnly={!agent.canEdit}
        maxLength={MAX_TEAM_INSTRUCTIONS_CHARS}
        onChange={(event) => setTyped(event.target.value)}
        placeholder={
          agent.canEdit
            ? "Captions in our brand colour, never all capitals.\nClips no longer than 30 seconds."
            : "Nothing yet."
        }
        className="min-h-48"
      />
      <p className="text-muted-foreground text-sm text-pretty">
        What your team&apos;s agent should always or never do. Anyone can still ask for something
        different in a chat. Nothing here changes which tools it has or what it asks before doing.
        {!agent.canEdit && " Only a team owner or admin can change it."}
      </p>
      {agent.canEdit && changed && (
        <div className="flex items-center gap-2">
          <Button onClick={onSave} disabled={saving}>
            {saving ? "Saving" : "Save To Draft"}
          </Button>
          <Button variant="ghost" onClick={() => setTyped(null)}>
            Undo Changes
          </Button>
        </div>
      )}
    </div>
  );
}
