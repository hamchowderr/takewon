"use client";

import { api } from "@convex/_generated/api";
import { MAX_TEAM_INSTRUCTIONS_CHARS } from "@takewon/automation-core";
import { useMutation } from "convex/react";
import { Pencil, Plus } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { showAgent } from "@/lib/agent-open";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { errorMessage } from "@/lib/catalog";
import { useActiveTeam } from "@/lib/team-context";

import type { LoadedAgent } from "./types";

/** What the team's agent should always or never do: saved into the draft. */
export function InstructionsTab({ agent }: { agent: LoadedAgent }) {
  const team = useActiveTeam();
  const save = useMutation(api.agent.teamAgent.saveInstructions);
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

  const empty = shown.trim() === "";
  const add = (line: string) => setTyped(shown.trim() ? `${shown.trimEnd()}\n${line}` : line);
  // Read as a page (Copilot Studio's agent overview) until someone edits; a member only reads.
  const [editing, setEditing] = useState(false);
  const writing = agent.canEdit && (editing || changed || empty);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-start gap-4">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <label htmlFor="agent-instructions" className="font-medium">
            Instructions
          </label>
          <p className="text-muted-foreground text-sm text-pretty">
            What your team&apos;s agent should always or never do, for everyone on the team. To ask
            it for something now,{" "}
            <button
              type="button"
              onClick={() => showAgent(true)}
              className="text-foreground font-medium underline underline-offset-4"
            >
              open the chat
            </button>
            .{!agent.canEdit && " Only a team owner or admin can change it."}
          </p>
        </div>
        {agent.canEdit && !writing && (
          <Button variant="secondary" size="sm" onClick={() => setEditing(true)}>
            <Pencil />
            Edit
          </Button>
        )}
      </div>
      {writing ? (
        <div className="bg-surface focus-within:ring-ring/40 flex flex-col rounded-xl transition-shadow focus-within:ring-2">
          <Textarea
            id="agent-instructions"
            autoFocus={editing}
            value={shown}
            maxLength={MAX_TEAM_INSTRUCTIONS_CHARS}
            onChange={(event) => setTyped(event.target.value)}
            placeholder="Write one rule per line."
            className="field-sizing-content min-h-40 resize-none border-0 bg-transparent px-4 py-3.5 text-[0.9375rem] leading-relaxed shadow-none focus-visible:ring-0 dark:bg-transparent"
          />
          <div className="flex min-h-12 flex-wrap items-center gap-2 px-4 pb-3">
            <span className="text-muted-foreground text-xs tabular-nums">
              {shown.length.toLocaleString()} / {MAX_TEAM_INSTRUCTIONS_CHARS.toLocaleString()}
            </span>
            <div className="ml-auto flex items-center gap-2">
              {(changed || (editing && !empty)) && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setTyped(null);
                    setEditing(false);
                  }}
                >
                  {changed ? "Undo Changes" : "Done"}
                </Button>
              )}
              {changed && (
                <Button size="sm" onClick={onSave} disabled={saving}>
                  {saving ? "Saving" : "Save To Draft"}
                </Button>
              )}
            </div>
          </div>
        </div>
      ) : (
        <Textarea
          id="agent-instructions"
          value={shown}
          readOnly
          placeholder="Nothing yet."
          className="field-sizing-content min-h-0 resize-none rounded-none border-0 bg-transparent p-0 text-[0.9375rem] leading-relaxed shadow-none focus-visible:ring-0 dark:bg-transparent"
        />
      )}
      {agent.canEdit && empty && (
        <div className="flex flex-col gap-1.5">
          <h2 className="text-muted-foreground text-sm">Start from one of these</h2>
          <ul aria-label="Example instructions" className="flex flex-col gap-0.5">
            {EXAMPLES.map((example) => (
              <li key={example}>
                <button
                  type="button"
                  onClick={() => add(example)}
                  className="hover:bg-surface-hover focus-visible:ring-ring/50 flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left text-sm transition-colors outline-none focus-visible:ring-3"
                >
                  <Plus className="text-muted-foreground size-4 shrink-0" aria-hidden="true" />
                  {example}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      <p className="text-muted-foreground text-sm text-pretty">
        Nothing here changes which tools it has or what it asks before doing. That is on Tools.
      </p>
    </div>
  );
}

/** Rules teams write most, offered when there are none yet. */
const EXAMPLES = [
  "Captions in our brand colour, never all capitals.",
  "Clips no longer than 30 seconds.",
  "Ask before using music we have not used before.",
  "Write titles the way we talk: short, no emojis.",
] as const;
