"use client";

import type { AutomationNode, Brand } from "@takewon/automation-core";
import {
  CAPTION_LANGUAGE_SETTING,
  CAPTION_STYLE_SETTING,
  isCaptionStep,
  nodeTypeOf,
} from "@takewon/automation-core";
import { getStep, SAVED_LOOK_STEP, type StepDefinition } from "@takewon/step-catalog";
import { ChevronRight, Copy, Plus, Trash2 } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";

import { StepFields } from "@/components/steps/setting-fields";
import {
  fromInput,
  type StepFieldList,
  toInput,
  useStepFields,
} from "@/components/steps/step-fields";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";

import { nodeTitle } from "@/lib/automations";

import { TeamApprovalSettings } from "./approval-panel.paid";
import type { AgentPart } from "./agent-parts";
import { AgentStepMain, AgentStepMore } from "./agent-step-settings";
import { AgentTools } from "./agent-tools-settings";

import { LogicSettings } from "./logic-panel";
import { LOOK_SETTING, LookPicker } from "./look-picker";
import { MomentsMore } from "./moments-settings";
import { BrollMore } from "./broll-settings";
import { CaptionLanguagePicker } from "./caption-language-picker";

import { useTeamStepsVersion } from "@/lib/team-steps-sync";
import { nodeLook } from "./node-look";
import { CaptionStylePicker, type TeamCaptions } from "./caption-style-picker";
import { JoinSetting, joinNames } from "./join-setting";
import { brandFieldsOf, fileSources, HandledList, handledFor } from "./step-handled";
import { stepSummary } from "./step-summary";
import { KindSettings, RunAutomationSettings } from "./step-kind-settings";

type NodeContent = Omit<AutomationNode, "position">;

/** Which part of an Agent step was clicked on the canvas: opens and shows where it is set. */
function useShownPart(show: (AgentPart & { at: number }) | undefined, nodeId: string) {
  const [moreOpen, setMoreOpen] = useState(show?.part === "model");
  // The model is set under More options, so a click on the model circle opens them.
  const [seenShow, setSeenShow] = useState(show);
  if (seenShow !== show) {
    setSeenShow(show);
    if (show?.part === "model") setMoreOpen(true);
  }
  // A part of an Agent step clicked on the canvas: bring where it is set into view.
  useEffect(() => {
    if (!show) return;
    const target =
      show.part === "model"
        ? "fallback"
        : show.part === "memory"
          ? "memory"
          : show.tool === undefined
            ? "add-tool"
            : `tool-${show.tool}-item`;
    const frame = requestAnimationFrame(() => {
      const element = document.getElementById(`node-${nodeId}-${target}`);
      element?.scrollIntoView({ block: "center" });
      element?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [show, nodeId]);
  return [moreOpen, setMoreOpen] as const;
}

/** The step's icon, name, on/off switch and buttons, and what it does underneath. */
function StepHeader({
  node,
  onChange,
  onRemove,
  onDuplicate,
}: {
  node: NodeContent;
  onChange: (patch: Partial<NodeContent>) => void;
  onRemove: () => void;
  onDuplicate?: () => void;
}) {
  const look = nodeLook(node);
  return (
    // The step's name and its buttons share one line; what it does reads across the
    // whole panel underneath instead of being squeezed beside the buttons. The one column
    // is never wider than the panel: a long name is cut short with "…" instead of
    // stretching it and pushing the buttons and text past the edge.
    <div className="grid grid-cols-[minmax(0,1fr)] gap-2">
      <div className="flex items-center gap-3">
        <span className="bg-muted flex size-9 shrink-0 items-center justify-center rounded-lg">
          <look.icon className={`size-5 ${look.tint}`} aria-hidden="true" />
        </span>
        <h2 className="min-w-0 flex-1 truncate text-sm font-semibold" title={nodeTitle(node)}>
          {nodeTitle(node)}
        </h2>
        {node.kind !== "if" && (
          <Switch
            className="shrink-0"
            checked={!node.off}
            onCheckedChange={(on) => onChange({ off: on ? undefined : true })}
            aria-label={node.off ? "Turn this step on" : "Turn this step off"}
            title={node.off ? "Turned off. Turn it on" : "Turn off without removing it"}
          />
        )}
        {onDuplicate && (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="text-muted-foreground shrink-0"
            title="Duplicate (Ctrl+D)"
            onClick={onDuplicate}
          >
            <Copy />
            <span className="sr-only">Duplicate step</span>
          </Button>
        )}
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="text-muted-foreground -mr-1 shrink-0"
          title="Remove step"
          onClick={onRemove}
        >
          <Trash2 />
          <span className="sr-only">Remove step</span>
        </Button>
      </div>
      <p className="text-muted-foreground text-xs text-pretty">
        {nodeTypeOf(node)?.description ?? "This step is no longer in the catalog."}
      </p>
    </div>
  );
}

/** Says when the step is off, or uses brand settings the team has not added yet. */
function StepNotices({ off, unset }: { off?: boolean; unset: string[] }) {
  return (
    <>
      {off && (
        <Alert>
          <AlertDescription>
            Turned off. Runs skip this step&apos;s work and hand its files straight to the next
            step. Its settings are kept for when you turn it back on.
          </AlertDescription>
        </Alert>
      )}
      {unset.length > 0 && (
        <Alert>
          <AlertDescription>
            This step uses your team&apos;s {unset.join(" and ")}, which is not set yet.{" "}
            <Link
              href="/brand"
              className="text-foreground font-medium underline underline-offset-4"
            >
              Add it in Settings
            </Link>
            . It is set once and every automation uses it.
          </AlertDescription>
        </Alert>
      )}
    </>
  );
}

/** What goes into a step, what comes out, and the edit it makes, in plain words. */
function StepSummary({ step, input }: { step: StepDefinition; input: Record<string, unknown> }) {
  const { takes, gives, edit } = stepSummary(step, input);
  const rows = [["Takes", takes], ["Gives back", gives], ...(edit ? [["Does", edit]] : [])];
  return (
    <dl
      aria-label="What this step does"
      className="bg-muted/50 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 rounded-lg px-3 py-2 text-xs"
    >
      {rows.map(([term, words]) => (
        <div key={term} className="contents">
          <dt className="text-muted-foreground">{term}</dt>
          <dd className="text-pretty">{words}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Where a step's files go when it fails, and the button to add a step there. */
function IfItFails({ failSteps, onAdd }: { failSteps?: string[]; onAdd: () => void }) {
  const some = failSteps !== undefined && failSteps.length > 0;
  return (
    <section aria-label="If it fails" className="flex items-center justify-between gap-2 pt-2">
      <div className="grid min-w-0">
        <h3 className="text-sm font-medium">If it fails</h3>
        <p className="text-muted-foreground text-xs text-pretty">
          {some
            ? `Its files go to ${joinNames(failSteps)} instead, and the run carries on.`
            : "The run stops here. Add a step to try something else with its files."}
        </p>
      </div>
      <Button type="button" size="sm" variant="outline" className="shrink-0" onClick={onAdd}>
        <Plus />
        {some ? "Add another" : "Add a step"}
      </Button>
    </section>
  );
}

/** The name on the canvas and the settings that are not asked for up front. */
function MoreOptions({
  node,
  open,
  onOpenChange,
  onChange,
  stepFields,
}: {
  node: NodeContent;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onChange: (patch: Partial<NodeContent>) => void;
  stepFields: React.ReactNode;
}) {
  return (
    <Collapsible open={open} onOpenChange={onOpenChange}>
      <CollapsibleTrigger className="group text-muted-foreground hover:text-foreground flex w-full items-center gap-1.5 rounded-md py-1 text-sm font-medium outline-none focus-visible:underline">
        <ChevronRight
          className="size-4 transition-transform group-data-[state=open]:rotate-90"
          aria-hidden="true"
        />
        More options
      </CollapsibleTrigger>
      <CollapsibleContent>
        <FieldGroup className="pt-3">
          <Field>
            <FieldLabel htmlFor="node-label">Name on the canvas</FieldLabel>
            <Input
              id="node-label"
              value={node.label ?? ""}
              placeholder={nodeTitle({ ...node, label: undefined })}
              maxLength={60}
              onChange={(event) => onChange({ label: event.target.value || undefined })}
              autoComplete="off"
            />
          </Field>
          {node.kind === "moments" && (
            <MomentsMore node={node} onChange={(input) => onChange({ input })} />
          )}
          {node.kind === "broll" && (
            <BrollMore node={node} onChange={(input) => onChange({ input })} />
          )}
          {node.kind === "agent" && (
            <AgentStepMore node={node} onChange={(input) => onChange({ input })} />
          )}
          {stepFields}
        </FieldGroup>
      </CollapsibleContent>
    </Collapsible>
  );
}

const NONE_SET: Record<string, string> = {};

/** The toolkit settings of a step, split into those asked for first and the rest. */
function useStepSettings(
  node: NodeContent,
  onChange: (patch: Partial<NodeContent>) => void,
  setByTrigger: Record<string, string>,
) {
  const step = node.kind === "step" ? getStep(node.stepId ?? "") : undefined;
  const nodeType = nodeTypeOf(node);
  const allFields = useStepFields(node.stepId ?? "");
  // Settings taken from the file or the folders that started the run are never filled in
  // by hand. The saved look is picked by name from the team's looks, never typed.
  const picksLook = node.kind === "step" && node.stepId === SAVED_LOOK_STEP;
  const fields = allFields?.filter(
    ({ name }) =>
      !nodeType?.fromStart?.[name] && !setByTrigger[name] && !(picksLook && name === LOOK_SETTING),
  );
  const [values, setValues] = useState(() => fromInput(node.input));
  const [problem, setProblem] = useState<string | null>(null);
  const change = (name: string, value: string) => {
    if (!fields) return;
    const next = { ...values, [name]: value };
    setValues(next);
    const parsed = toInput(fields, next);
    setProblem(parsed.ok ? null : parsed.message);
    // The caption style and language are not the toolkit's fields, so they are carried
    // over by hand.
    const own = Object.fromEntries(
      [CAPTION_STYLE_SETTING, CAPTION_LANGUAGE_SETTING].flatMap((name) =>
        node.input[name] ? [[name, node.input[name]]] : [],
      ),
    );
    if (parsed.ok) onChange({ input: { ...parsed.input, ...own } });
  };
  // A picker that writes the whole input keeps the typed values in step with it.
  const replace = (input: Record<string, unknown>) => {
    setValues(fromInput(input));
    onChange({ input });
  };
  return { step, fields, picksLook, values, problem, change, replace };
}

/**
 * Settings for the step selected on the canvas. Mount with key={node.id}.
 *
 * Only what the step cannot work out is asked for up front. What it takes care of by
 * itself is listed in one short block, and everything else sits under "More options".
 */
export function NodePanel({
  node,
  before,
  startGivesFile,
  filled,
  setByTrigger = NONE_SET,
  brand,
  music,
  onChange,
  onRemove,
  onDuplicate,
  failSteps,
  onAddOnFailure,
  waitsFor,
  automationId,
  feedsFollow,
  captions,
  show,
}: {
  node: NodeContent;
  /** The steps that run before this one, nearest first. Their files can be used here. */
  before: NodeContent[];
  /** Whether the automation's start hands over a file. */
  startGivesFile: boolean;
  /** Settings an earlier step fills in by itself, with a line saying from where. */
  filled: Record<string, string>;
  /** Settings the trigger fills in on every run, which are never asked for here. */
  setByTrigger?: Record<string, string>;
  /** The team's logo, colour, font and music from Settings. */
  brand: Brand;
  /** The team's music library, to pick a track from by name. */
  music: { name: string; file: string }[];
  onChange: (patch: Partial<NodeContent>) => void;
  onRemove: () => void;
  /** Puts a copy of the step beside it. */
  onDuplicate?: () => void;
  /** The names of the steps that run when this one fails. */
  failSteps?: string[];
  /** Adds a step that runs when this one fails. Absent for steps that cannot fail over. */
  onAddOnFailure?: () => void;
  /** The names of the steps straight before this one. With two or more, it joins them. */
  waitsFor?: string[];
  /** The automation being edited, which a Run an automation step cannot pick. */
  automationId?: string;
  /** A Clips step whose clips go straight to Follow the speaker, so they keep their shape. */
  feedsFollow?: boolean;
  /** The team's captions from Settings, for a caption step. */
  captions?: TeamCaptions;
  /**
   * For an Agent step: the part clicked on the canvas, to open its setting. `at` changes with
   * each click, so clicking the same part again shows it again.
   */
  show?: AgentPart & { at: number };
}) {
  useTeamStepsVersion();
  const { step, fields, picksLook, values, problem, change, replace } = useStepSettings(
    node,
    onChange,
    setByTrigger,
  );
  const [moreOpen, setMoreOpen] = useShownPart(show, node.id);

  const automaticField = step?.primaryInput ?? step?.listInput?.field ?? null;
  const brandFields = brandFieldsOf(node, brand, music);
  // Asked for up front: what is required and nothing else supplies, and what the step
  // names as worth asking first.
  const askFirst = new Set(step?.askFirst ?? []);
  const needed = (fields ?? []).filter(
    ({ name, required }) =>
      (required || askFirst.has(name)) && name !== automaticField && !brandFields[name],
  );
  const rest = (fields ?? []).filter((field) => !needed.includes(field));
  const captionStep = node.kind === "step" && isCaptionStep(node.stepId) && captions;
  const { handled, unset } = handledFor({
    node,
    automaticField,
    filled: { ...filled, ...setByTrigger },
    captions: captionStep,
    brandFields,
    brand,
    music,
    required: (name) => Boolean(fields?.find((field) => field.name === name)?.required),
  });
  const automatic = {
    field: automaticField,
    sources: fileSources(before, startGivesFile),
    filled,
    brand: brandFields,
  };
  const fieldsFor = (list: StepFieldList) => (
    <StepFields
      fields={list}
      values={values}
      idPrefix={`node-${node.id}`}
      automatic={automatic}
      onChange={change}
    />
  );

  return (
    <div className="flex flex-col gap-4">
      <StepHeader node={node} onChange={onChange} onRemove={onRemove} onDuplicate={onDuplicate} />
      {step && <StepSummary step={step} input={node.input} />}
      {waitsFor && waitsFor.length > 1 && node.kind !== "if" && (
        <JoinSetting node={node} waitsFor={waitsFor} onChange={onChange} />
      )}
      <StepNotices off={node.off} unset={unset} />
      <KindSettings node={node} before={before} onChange={onChange} feedsFollow={feedsFollow} />
      {picksLook && <LookPicker nodeId={node.id} input={node.input} onChange={replace} />}
      {captionStep && <CaptionStylePicker node={node} captions={captionStep} onChange={replace} />}
      {captionStep && node.stepId === "video-caption" && (
        <CaptionLanguagePicker nodeId={node.id} input={node.input} onChange={replace} />
      )}
      {node.kind === "agent" && (
        <>
          <AgentStepMain
            node={node}
            onChange={onChange}
            insert={{ automationId, before, startGivesFile }}
          />
          <AgentTools
            node={node}
            onChange={(input) => onChange({ input })}
            openTool={show?.part === "tools" ? show : undefined}
          />
        </>
      )}
      {node.kind === "approval" && <TeamApprovalSettings node={node} onChange={onChange} />}
      {(node.kind === "if" || node.kind === "wait" || node.kind === "send") && (
        <LogicSettings node={node} onChange={onChange} />
      )}
      {node.kind === "automation" && (
        <RunAutomationSettings node={node} automationId={automationId} onChange={onChange} />
      )}
      {node.kind === "step" && fields && needed.length > 0 && (
        <FieldGroup>{fieldsFor(needed)}</FieldGroup>
      )}
      {problem && (
        <Alert variant="destructive">
          <AlertDescription>{problem}</AlertDescription>
        </Alert>
      )}
      <HandledList handled={handled} />
      {node.kind === "step" && !picksLook && needed.length === 0 && unset.length === 0 && (
        <p className="text-muted-foreground text-sm">Nothing to set. This step works as it is.</p>
      )}
      <MoreOptions
        node={node}
        open={moreOpen}
        onOpenChange={setMoreOpen}
        onChange={onChange}
        stepFields={node.kind === "step" && fields ? fieldsFor(rest) : null}
      />
      {onAddOnFailure && <IfItFails failSteps={failSteps} onAdd={onAddOnFailure} />}
    </div>
  );
}
