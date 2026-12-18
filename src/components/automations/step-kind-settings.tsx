"use client";

import type { AutomationNode } from "@takewon/automation-core";
import { getPlatform, waitsForRun } from "@takewon/automation-core";

import Link from "next/link";

import { Switch } from "@/components/ui/switch";

import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";

import { AutomationPicker } from "./automation-picker";

import { ChaptersMain, MomentsMain } from "./moments-settings";
import { BrollMain, BrollPlanMain } from "./broll-settings";

import { CleanupMain } from "./cleanup-settings";
import { EditStyleMain } from "./edit-style-settings";
import { FootageMain } from "./footage-settings";
import { SubtitleLanguagesPicker } from "./subtitle-languages-picker";
import { CarouselMain } from "./carousel-settings";
import { MotionMain, MotionPlanMain, SoundEffectsMain } from "./motion-settings";
import { PlatformPicker } from "./platform-picker";

type NodeContent = Omit<AutomationNode, "position">;

type KindProps = {
  node: NodeContent;
  before: NodeContent[];
  onChange: (patch: Partial<NodeContent>) => void;
  feedsFollow?: boolean;
};

/** Each kind of step's own settings, shown above its toolkit settings. */
const KIND_SETTINGS: Partial<Record<NodeContent["kind"], (props: KindProps) => React.ReactNode>> = {
  export: () => (
    <p className="text-muted-foreground text-sm text-pretty">
      Nothing to set up. When a run finishes, press Open in editor on the run to download the
      timeline. Your editors are picked once in{" "}
      <Link href="/settings/editors" className="text-foreground underline underline-offset-4">
        Settings
      </Link>
      .
    </p>
  ),
  clips: ({ node, feedsFollow, onChange }) => (
    <Field>
      <FieldLabel>Platform</FieldLabel>
      <PlatformPicker
        compact
        followed={feedsFollow}
        value={getPlatform(node.input.platform)?.name}
        onChange={(platform) => onChange({ input: { ...node.input, platform } })}
      />
    </Field>
  ),
  moments: ({ node, feedsFollow, onChange }) => (
    <MomentsMain node={node} feedsFollow={feedsFollow} onChange={(input) => onChange({ input })} />
  ),
  carousel: ({ node, onChange }) => (
    <CarouselMain key={node.id} node={node} onChange={(input) => onChange({ input })} />
  ),
  chapters: ({ node, onChange }) => (
    <ChaptersMain node={node} onChange={(input) => onChange({ input })} />
  ),
  broll: ({ node, before, onChange }) => (
    <BrollMain
      node={node}
      planned={before.some((one) => one.kind === "broll-plan")}
      onChange={(input) => onChange({ input })}
    />
  ),
  "broll-plan": ({ node, onChange }) => (
    <BrollPlanMain node={node} onChange={(input) => onChange({ input })} />
  ),
  motion: ({ node, before, onChange }) => (
    <MotionMain
      key={node.id}
      node={node}
      planned={before.some((one) => one.kind === "motion-plan")}
      onChange={(input) => onChange({ input })}
    />
  ),
  "motion-plan": ({ node, onChange }) => (
    <MotionPlanMain node={node} onChange={(input) => onChange({ input })} />
  ),
  "sound-effects": ({ node, onChange }) => (
    <SoundEffectsMain node={node} onChange={(input) => onChange({ input })} />
  ),
  cleanup: ({ node, onChange }) => (
    <CleanupMain key={node.id} node={node} onChange={(input) => onChange({ input })} />
  ),
  "edit-style": ({ node, onChange }) => (
    <EditStyleMain key={node.id} node={node} onChange={(input) => onChange({ input })} />
  ),
  "footage-check": ({ node, onChange }) => (
    <FootageMain key={node.id} node={node} onChange={(input) => onChange({ input })} />
  ),
  subtitles: ({ node, onChange }) => (
    <SubtitleLanguagesPicker
      nodeId={node.id}
      input={node.input}
      onChange={(input) => onChange({ input })}
    />
  ),
};

/** The settings only a step of this kind has. */
export function KindSettings(props: KindProps) {
  const settings = KIND_SETTINGS[props.node.kind];
  return settings ? settings(props) : null;
}

/** A Run an automation step: which automation, and whether to wait for it. */
export function RunAutomationSettings({
  node,
  automationId,
  onChange,
}: {
  node: NodeContent;
  automationId?: string;
  onChange: (patch: Partial<NodeContent>) => void;
}) {
  return (
    <FieldGroup>
      <Field>
        <FieldLabel htmlFor={`node-${node.id}-automation`}>Automation to run</FieldLabel>
        <AutomationPicker
          id={`node-${node.id}-automation`}
          value={typeof node.input.automation === "string" ? node.input.automation : ""}
          exclude={automationId ?? ""}
          onChange={(automation) => onChange({ input: { ...node.input, automation } })}
        />
      </Field>
      <Field orientation="horizontal">
        <Switch
          id={`node-${node.id}-wait`}
          checked={waitsForRun(node)}
          onCheckedChange={(wait) => onChange({ input: { ...node.input, wait } })}
        />
        <FieldLabel htmlFor={`node-${node.id}-wait`}>Wait for it to finish</FieldLabel>
      </Field>
      <p className="text-muted-foreground text-xs text-pretty">
        {waitsForRun(node)
          ? "The files that reach this step go to it. When its run finishes, the files it made carry on from here. If it fails, so does this step."
          : "The files that reach this step go to it, and this run carries on with them straight away without waiting."}{" "}
        It runs the published version.
      </p>
    </FieldGroup>
  );
}
