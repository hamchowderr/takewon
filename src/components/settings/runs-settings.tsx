"use client";

import { api } from "@convex/_generated/api";
import { useMutation } from "convex/react";
import { type FormEvent, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { errorMessage } from "@/lib/catalog";
import { useActiveTeam } from "@/lib/team-context";

import { SettingRow, SettingsLoading, SettingsSection, useTeamSettings } from "./settings-shell";

type Loaded = NonNullable<ReturnType<typeof useTeamSettings>>;

const FAILED = "The setting could not be saved. Try again.";

/** One typed setting: what was typed until it saves, and whether it is saving. */
function useSaved<T>(
  save: (value: T) => Promise<unknown>,
  done: (value: T) => string,
  failed = FAILED,
) {
  const [typed, setTyped] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  async function run(value: T) {
    setSaving(true);
    try {
      await save(value);
      setTyped(null);
      toast.success(done(value));
    } catch (caught) {
      toast.error(errorMessage(caught, failed));
    } finally {
      setSaving(false);
    }
  }
  return { typed, setTyped, saving, run };
}

function SaveButton({ show, saving }: { show: boolean; saving: boolean }) {
  if (!show) return null;
  return (
    <Button type="submit" disabled={saving}>
      {saving ? "Saving" : "Save"}
    </Button>
  );
}

/** A whole number between two limits, saved with its own button. */
function NumberSetting({
  id,
  label,
  description,
  min,
  max,
  saved,
  canEdit,
  save,
}: {
  id: string;
  label: string;
  description: string;
  min: number;
  max: number;
  saved: number;
  canEdit: boolean;
  save: (value: number) => Promise<unknown>;
}) {
  const { typed, setTyped, saving, run } = useSaved(save, () => "Saved");
  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (typed !== null) await run(Number(typed));
  }
  return (
    <form onSubmit={onSubmit}>
      <SettingRow label={label} htmlFor={id} description={description}>
        <Input
          id={id}
          type="number"
          min={min}
          max={max}
          step={1}
          className="w-20 tabular-nums"
          value={typed ?? String(saved)}
          onChange={(event) => setTyped(event.target.value)}
          disabled={!canEdit}
          required
        />
        <SaveButton show={canEdit && typed !== null} saving={saving} />
      </SettingRow>
    </form>
  );
}

/** The AI limit as typed, "$1.50" or "1.5", in dollars; blank is no limit. */
export function dollarsOf(typed: string): number | null {
  const trimmed = typed.trim().replace(/^\$/, "");
  return trimmed === "" ? null : Number(trimmed);
}

function AiLimitSetting({ settings }: { settings: Loaded }) {
  const team = useActiveTeam();
  const setAiLimit = useMutation(api.team.teamSettings.setAiLimit);
  const { typed, setTyped, saving, run } = useSaved(
    (dollars: number | null) => setAiLimit({ organizationId: team.id, dollars }),
    (dollars) => (dollars === null ? "No limit for AI" : "Saved"),
    "The limit could not be saved. Try again.",
  );
  const saved = settings.aiLimit === null ? "" : settings.aiLimit.toFixed(2);
  const range = settings.aiLimitRange;
  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (typed !== null) await run(dollarsOf(typed));
  }
  return (
    <form onSubmit={onSubmit}>
      <SettingRow
        label="Limit for AI per Run"
        htmlFor="ai-limit"
        description={`Best Moments, Chapters, B-Roll plans and AI motion plans ask the AI once for each video. A step that could take a run past this stops before asking. Blank for no limit, or $${range.min.toFixed(2)} to $${range.max}.`}
      >
        <div className="relative">
          <span className="text-muted-foreground pointer-events-none absolute inset-y-0 left-3 flex items-center text-sm">
            $
          </span>
          <Input
            id="ai-limit"
            inputMode="decimal"
            className="w-28 pl-6 tabular-nums"
            placeholder="No limit"
            value={typed ?? saved}
            onChange={(event) => setTyped(event.target.value)}
            disabled={!settings.canEdit}
          />
        </div>
        <SaveButton
          show={settings.canEdit && typed !== null && typed.trim() !== saved}
          saving={saving}
        />
      </SettingRow>
    </form>
  );
}

/** Whether in-between files are cleared, and after how many days. */
function ClearInBetween({ settings }: { settings: Loaded }) {
  const team = useActiveTeam();
  const setClear = useMutation(api.team.teamSettings.setClearInBetween);
  const { typed, setTyped, saving, run } = useSaved(
    (days: number | null) => setClear({ organizationId: team.id, days }),
    (days) => (days === null ? "In-between files are kept" : "Saved"),
  );
  const keepDays = settings.clearInBetweenDays;
  const range = settings.clearInBetweenRange;
  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (typed !== null) await run(Number(typed));
  }
  return (
    <>
      <SettingRow
        label="Clear In-Between Files"
        htmlFor="clear-in-between"
        description="Each step of a run leaves a file behind for the next one. When this is on, those are taken away once a day after the run finished well, to save storage. A run's results, files in your Library, reviews and projects, and files of failed runs are always kept. Off: nothing is ever taken away."
      >
        <Switch
          id="clear-in-between"
          checked={keepDays !== null}
          disabled={!settings.canEdit || saving}
          onCheckedChange={(on) => void run(on ? range.usual : null)}
        />
      </SettingRow>
      {keepDays !== null && (
        <form onSubmit={onSubmit}>
          <SettingRow
            label="Keep Them For"
            htmlFor="keep-days"
            description={`Days after the run finished. ${range.min} to ${range.max}.`}
          >
            <div className="flex items-center gap-2">
              <Input
                id="keep-days"
                type="number"
                min={range.min}
                max={range.max}
                step={1}
                className="w-20 tabular-nums"
                value={typed ?? String(keepDays)}
                onChange={(event) => setTyped(event.target.value)}
                disabled={!settings.canEdit}
                required
              />
              <span className="text-muted-foreground text-sm">days</span>
            </div>
            <SaveButton show={settings.canEdit && typed !== null} saving={saving} />
          </SettingRow>
        </form>
      )}
    </>
  );
}

function RunsForms({ settings }: { settings: Loaded }) {
  const team = useActiveTeam();
  const setLimit = useMutation(api.team.teamSettings.setMaxParallelJobs);
  const setRetries = useMutation(api.team.teamSettings.setStepRetries);
  return (
    <SettingsSection
      title="Runs"
      description="How runs use this toolkit, and what happens when a step fails."
      data-testid="runs-settings"
    >
      <NumberSetting
        id="max-parallel"
        label="Jobs at Once"
        description={`How many jobs your toolkit works on at the same time. The rest wait their turn. 1 to ${settings.mostAllowed}.`}
        min={1}
        max={settings.mostAllowed}
        saved={settings.maxParallelJobs}
        canEdit={settings.canEdit}
        save={(maxParallelJobs) => setLimit({ organizationId: team.id, maxParallelJobs })}
      />
      <NumberSetting
        id="step-retries"
        label="Tries After a Failure"
        description={`How many more times a failed step tries before the run stops and the team is told. 0 to ${settings.mostRetries}.`}
        min={0}
        max={settings.mostRetries}
        saved={settings.stepRetries}
        canEdit={settings.canEdit}
        save={(stepRetries) => setRetries({ organizationId: team.id, stepRetries })}
      />
      <AiLimitSetting settings={settings} />
      <ClearInBetween settings={settings} />
      {!settings.canEdit && (
        <p className="text-muted-foreground text-sm">
          Only a team owner or admin can change these.
        </p>
      )}
    </SettingsSection>
  );
}

/**
 * How runs use the toolkit: jobs at once, and what happens when a step fails. On the Toolkit
 * page, only for whoever runs the toolkit (a team on its own, or the operator).
 */
export function RunsSettings() {
  const settings = useTeamSettings();
  if (!settings) return <SettingsLoading />;
  return <RunsForms settings={settings} />;
}
