"use client";

import { api } from "@convex/_generated/api";
import { type AgentSettings } from "@takewon/automation-core";
import { useMutation } from "convex/react";
import { type FormEvent, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { errorMessage } from "@/lib/catalog";
import { useActiveTeam } from "@/lib/team-context";

import { SettingsSection } from "./settings-shell";

/** "Default" in the model list: the agent server's own model. */
const DEFAULT = "default";

type ModelOption = { id: string; name: string; note: string };

const same = (a: AgentSettings, b: AgentSettings) =>
  a.model === b.model && a.houseRules.trim() === b.houseRules.trim();

/**
 * The model the team's agent runs on. What it is told and its skills are in the Agent
 * page's Instructions (agent-page/instructions-tab.tsx), and the platforms it makes clips
 * for are in its Knowledge (agent-page/default-platforms.tsx).
 */
export function AgentCard({
  agent,
  models,
  canEdit,
  defaultModel = null,
}: {
  agent: AgentSettings;
  models: ModelOption[];
  /** Kept for callers; house rules moved to the Agent page's Instructions. */
  mostHouseRules?: number;
  canEdit: boolean;
  /** The agent server's own model by name, once it has said; null until then. */
  defaultModel?: string | null;
}) {
  const team = useActiveTeam();
  const setAgent = useMutation(api.team.teamSettings.setAgent);
  // What this person has changed and not saved yet; null shows what is saved.
  const [draft, setDraft] = useState<AgentSettings | null>(null);
  const [saving, setSaving] = useState(false);
  const shown = draft ?? agent;
  const changed = draft !== null && !same(draft, agent);
  const chosen = models.find((model) => model.id === shown.model);

  const change = (next: Partial<AgentSettings>) => setDraft({ ...shown, ...next });

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft) return;
    setSaving(true);
    try {
      await setAgent({ organizationId: team.id, agent: draft });
      setDraft(null);
      toast.success("Agent settings saved.");
    } catch (caught) {
      toast.error(errorMessage(caught, "The settings could not be saved. Try again."));
    } finally {
      setSaving(false);
    }
  }

  return (
    <SettingsSection id="agent">
      <form onSubmit={onSubmit}>
        <FieldGroup>
          <Field orientation="responsive">
            <FieldContent>
              <FieldLabel htmlFor="agent-model">Model</FieldLabel>
              <FieldDescription>
                {chosen?.note ??
                  (defaultModel
                    ? `Default is ${defaultModel}.`
                    : "The model takewon uses unless you pick one.")}
              </FieldDescription>
            </FieldContent>
            <Select
              value={shown.model ?? DEFAULT}
              onValueChange={(value) => change({ model: value === DEFAULT ? null : value })}
              disabled={!canEdit}
            >
              <SelectTrigger id="agent-model" className="w-56">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={DEFAULT}>Default</SelectItem>
                {models.map((model) => (
                  <SelectItem key={model.id} value={model.id}>
                    {model.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>

          {canEdit ? (
            <Field orientation="horizontal">
              <Button type="submit" disabled={saving || !changed}>
                {saving ? "Saving" : "Save"}
              </Button>
              {changed && (
                <Button type="button" variant="ghost" onClick={() => setDraft(null)}>
                  Undo changes
                </Button>
              )}
            </Field>
          ) : (
            <FieldDescription>Only a team owner or admin can change this.</FieldDescription>
          )}
        </FieldGroup>
      </form>
    </SettingsSection>
  );
}
