"use client";

import {
  agentStepSettings,
  type AutomationEdge,
  carouselNodeSettings,
  type AutomationNode,
  type Brand,
  BRANCH_LABELS,
  BRAND_WORDS,
  branchesOfKind,
  canFailOver,
  FAILURE_WAY,
  conditionSentence,
  footageCheckSentence,
  getPreset,
  missingBrandOf,
  missingSettings,
  NODE_GAP,
  type NodeGroup,
  nodeTypeOf,
  passedOverWithout,
  sendSentence,
  subtitleLanguagesSentence,
  waitSentence,
  approvalShort,
  waitsForRun,
  editStyleSettings,
  STRENGTH_LABELS,
} from "@takewon/automation-core";
import { CAROUSEL_LAYOUTS, getStep, type StepCategory } from "@takewon/step-catalog";
import { builtinEntry } from "@takewon/style-library";
import {
  BaseEdge,
  type Edge,
  EdgeLabelRenderer,
  type EdgeProps,
  EdgeToolbar,
  getBezierPath,
  getSmoothStepPath,
  Handle,
  MarkerType,
  type Node,
  type NodeProps,
  Position,
  useReactFlow,
} from "@xyflow/react";
import {
  CalendarClock,
  Languages,
  Clapperboard,
  Clock,
  Code,
  Film,
  FolderInput,
  FolderKanban,
  Hand,
  Layers,
  HardDriveUpload,
  Image as ImageIcon,
  type LucideIcon,
  Music,
  Palette,
  PictureInPicture2,
  Plus,
  Scissors,
  ScissorsLineDashed,
  ScanSearch,
  Send,
  Shapes,
  Signpost,
  Bot,
  Star,
  ListOrdered,
  AudioLines,
  ClipboardList,
  GalleryHorizontal,
  PanelsTopLeft,
  Terminal,
  Trash2,
  TriangleAlert,
  Upload,
  UserCheck,
  Waypoints,
  Webhook,
  Zap,
  CircleCheckBig,
  Workflow,
} from "lucide-react";
import { useReducedMotion } from "motion/react";
import { type CSSProperties, createContext, useContext, useEffect, useRef, useState } from "react";

import {
  nodeTitle,
  RUN_TRIGGER_LABELS,
  type RunTriggerKind,
  type Trigger,
  type TriggerKind,
  TRIGGER_LABELS,
  triggerSummary,
} from "@/lib/automations";
import { CATEGORY_LABELS } from "@/lib/catalog";
import { useDark } from "@/lib/use-dark";
import { cn } from "@/lib/utils";

import { STEP_ICONS } from "./step-icons";

import { type ShownStepStatus, StatusIcon } from "./run-status";
import { useTeamStepsVersion } from "@/lib/team-steps-sync";
import { AGENT_WIDTH, AgentParts, LINE_HOVER } from "./agent-parts";

export const TRIGGER_ID = "__trigger";

export const CATEGORY_ICONS: Record<StepCategory, LucideIcon> = {
  video: Film,
  audio: Music,
  media: Shapes,
  image: ImageIcon,
  recipe: Layers,
  team: Bot,
  ffmpeg: Terminal,
  code: Code,
  storage: HardDriveUpload,
};

/** The icon each group of the step list is shown with. */
export const GROUP_ICONS: Record<NodeGroup, LucideIcon> = {
  ...CATEGORY_ICONS,
  trigger: Zap,
  "ready-made": Scissors,
  logic: Waypoints,
  people: UserCheck,
};

export const TRIGGER_ICONS: Record<TriggerKind, LucideIcon> = {
  manual: Hand,
  webhook: Webhook,
  schedule: CalendarClock,
  upload: Upload,
  folder: FolderInput,
  finished: CircleCheckBig,
  slot: FolderKanban,
};

export const RUN_TRIGGER_ICONS: Record<RunTriggerKind, LucideIcon> = {
  ...TRIGGER_ICONS,
  automation: Workflow,
};

// One colour per kind of step, so a graph can be read at a glance.
const CATEGORY_TINTS: Record<StepCategory, string> = {
  video: "text-violet-600 dark:text-violet-400",
  audio: "text-sky-600 dark:text-sky-400",
  media: "text-teal-600 dark:text-teal-400",
  image: "text-pink-600 dark:text-pink-400",
  recipe: "text-amber-600 dark:text-amber-400",
  team: "text-fuchsia-600 dark:text-fuchsia-400",
  ffmpeg: "text-slate-600 dark:text-slate-300",
  code: "text-emerald-600 dark:text-emerald-400",
  storage: "text-blue-600 dark:text-blue-400",
};
export const TRIGGER_TINT = "text-rose-600 dark:text-rose-400";
const LOGIC_TINT = "text-indigo-600 dark:text-indigo-400";

/** "Boardroom, Normal": the style an Edit In A Style step uses, and how strongly. */
export function editStyleLine(input: Record<string, unknown> | undefined): string {
  const { style, strength } = editStyleSettings(input ?? {});
  if (!style) return "The upload's or team's style";
  const name = style.startsWith("builtin:") ? builtinEntry(style)?.name : "Saved style";
  return `${name ?? "Style no longer there"}, ${STRENGTH_LABELS[strength]}`;
}

/** The Agent step's line under its name: what it answers with, or what it still needs. */
export function agentLine(input: Record<string, unknown>): string {
  const settings = agentStepSettings(input);
  if (!settings.prompt.trim()) return "Needs a prompt";
  if (settings.answer === "yes-no") return "Answers yes or no";
  if (settings.answer === "pick-files") return "Picks files";
  if (settings.answer === "fields") {
    const count = settings.fields.length;
    return `Answers in ${count} field${count === 1 ? "" : "s"}`;
  }
  return "Answers in text";
}

/** The icon, colour and second line for a step, shared by the canvas and the small previews. */
export function nodeLook(node: Pick<AutomationNode, "kind" | "stepId" | "input">): {
  icon: LucideIcon;
  tint: string;
  kind: string;
} {
  if (node.kind === "approval") {
    return {
      icon: UserCheck,
      tint: "text-amber-600 dark:text-amber-400",
      kind: approvalShort(node.input),
    };
  }
  if (node.kind === "clips") {
    return {
      icon: Scissors,
      tint: "text-orange-600 dark:text-orange-400",
      kind: String(node.input.platform ?? "No platform picked"),
    };
  }
  if (node.kind === "moments") {
    const count = Number(node.input.count) || 5;
    return {
      icon: Star,
      tint: "text-orange-600 dark:text-orange-400",
      kind: node.input.platform
        ? `${count} for ${String(node.input.platform)}`
        : "No platform picked",
    };
  }
  if (node.kind === "broll") {
    const often = { light: "Now and then", busy: "Often" }[String(node.input.often)] ?? "Regularly";
    const from =
      node.input.sources === "library"
        ? "your library"
        : node.input.sources === "stock"
          ? "free stock"
          : "library and stock";
    return {
      icon: PictureInPicture2,
      tint: "text-orange-600 dark:text-orange-400",
      kind: `${often}, from ${from}`,
    };
  }
  if (node.kind === "broll-plan") {
    return {
      icon: Bot,
      tint: "text-orange-600 dark:text-orange-400",
      kind: "AI picks the moments",
    };
  }
  if (node.kind === "carousel") {
    const layout = CAROUSEL_LAYOUTS.find(
      (one) => one.id === carouselNodeSettings(node.input).layout,
    );
    return {
      icon: GalleryHorizontal,
      tint: "text-orange-600 dark:text-orange-400",
      kind: `AI writes it, ${layout?.title ?? "Headline"}`,
    };
  }
  if (node.kind === "chapters") {
    return {
      icon: ListOrdered,
      tint: "text-orange-600 dark:text-orange-400",
      kind: "From the transcript",
    };
  }
  if (node.kind === "motion-plan") {
    return {
      icon: ClipboardList,
      tint: CATEGORY_TINTS.video,
      kind: "AI plans the pieces",
    };
  }
  if (node.kind === "motion") {
    const preset = getPreset(node.input.style);
    return {
      icon: PanelsTopLeft,
      tint: CATEGORY_TINTS.video,
      kind: preset ? preset.name : "Your team's style",
    };
  }
  if (node.kind === "cleanup") {
    const hooks = node.input.hooks;
    return {
      icon: ScissorsLineDashed,
      tint: CATEGORY_TINTS.video,
      kind:
        hooks === "none"
          ? "One cleaned video"
          : hooks === "count"
            ? "First takes are hooks"
            : "Splits hook takes you name",
    };
  }
  if (node.kind === "footage-check") {
    return {
      icon: ScanSearch,
      tint: CATEGORY_TINTS.video,
      kind: footageCheckSentence(node.input),
    };
  }
  if (node.kind === "subtitles") {
    return {
      icon: Languages,
      tint: CATEGORY_TINTS.media,
      kind: subtitleLanguagesSentence(node.input),
    };
  }
  if (node.kind === "sound-effects") {
    const level = node.input.level;
    return {
      icon: AudioLines,
      tint: CATEGORY_TINTS.video,
      kind:
        level === "heavy" ? "On every number" : level === "light" ? "A few" : "Your team's level",
    };
  }
  if (node.kind === "if") {
    return { icon: Signpost, tint: LOGIC_TINT, kind: conditionSentence(node.input) };
  }
  if (node.kind === "wait") {
    return { icon: Clock, tint: LOGIC_TINT, kind: waitSentence(node.input) };
  }
  if (node.kind === "send") {
    return { icon: Send, tint: LOGIC_TINT, kind: sendSentence(node.input) };
  }
  if (node.kind === "agent") {
    return { icon: Bot, tint: "text-teal-700 dark:text-teal-400", kind: agentLine(node.input) };
  }
  if (node.kind === "automation") {
    return {
      icon: Workflow,
      tint: LOGIC_TINT,
      kind: waitsForRun(node) ? "Waits for it to finish" : "Starts it and carries on",
    };
  }
  if (node.kind === "edit-style") {
    return {
      icon: Palette,
      tint: "text-amber-600 dark:text-amber-400",
      kind: editStyleLine(node.input),
    };
  }
  if (node.kind === "export") {
    return {
      icon: Clapperboard,
      tint: "text-indigo-600 dark:text-indigo-400",
      kind: "Premiere, Resolve, Final Cut",
    };
  }
  const step = getStep(node.stepId ?? "");
  if (!step)
    return { icon: Shapes, tint: "text-muted-foreground", kind: "No longer in the catalog" };
  return {
    icon: STEP_ICONS[step.id] ?? CATEGORY_ICONS[step.category],
    tint: CATEGORY_TINTS[step.category],
    kind: CATEGORY_LABELS[step.category],
  };
}

/** A tool on an Agent step shows the icon and colour of the step it runs. */
function toolLook(type: string) {
  if (!type.startsWith("step:")) return undefined;
  const look = nodeLook({ kind: "step", stepId: type.slice("step:".length), input: {} });
  return { icon: look.icon, tint: look.tint };
}

export type StepNodeData = {
  node: Omit<AutomationNode, "position">;
  status?: ShownStepStatus;
  /** How many jobs the step fanned out to, in a run. */
  jobCount?: number;
  /** Nothing follows this step yet, so it offers to add one. */
  last?: boolean;
  /** For an If in the editor: the ways out nothing hangs off yet. Each offers to add a step. */
  openWays?: string[];
  /** In a run: what happened here in a few words, shown in place of the usual second line. */
  note?: string;
  /**
   * The way out for when this step fails: "used" when something hangs off it, "offered"
   * when the step is chosen in the editor, so a line can be drawn from it.
   */
  failWay?: "used" | "offered";
};
/** On a run's canvas, `runKind` is what started the run, which can be another run. */
export type TriggerNodeData = {
  trigger: Trigger;
  summary?: string;
  runKind?: RunTriggerKind;
  /** With several triggers, one that starts no step yet offers a "+" to start one. */
  idle?: boolean;
};
export type StepFlowNode = Node<StepNodeData, "step">;
export type TriggerFlowNode = Node<TriggerNodeData, "trigger">;
export type FlowNode = StepFlowNode | TriggerFlowNode;

/** Set by the editor; absent on a run, where nothing can be added. */
/** The team's brand, so a step knows whether Settings already supplies its logo or font. */
export const BrandContext = createContext<Brand>({});

export const AddAfterContext = createContext<((nodeId: string, way?: string) => void) | null>(null);

const tile =
  "bg-card relative flex size-20 items-center justify-center border border-transparent shadow-[0_1px_2px_rgb(0_0_0/0.05),0_6px_16px_-4px_rgb(0_0_0/0.10)] transition-[box-shadow,border-color]";
const caption =
  "pointer-events-none absolute top-full left-1/2 mt-2 grid w-44 -translate-x-1/2 text-center leading-tight";
// A point grows when pointed at, as n8n's do, and the one a dragged line would join turns
// the main colour (React Flow marks it .valid once the line could be kept).
const handle =
  "!size-2.5 !border-2 !border-background !bg-muted-foreground transition-[scale,background-color] duration-150 ease-out hover:scale-150 [&.valid]:!bg-primary [&.valid]:scale-150 motion-reduce:transition-none";
const plus =
  "nodrag bg-card text-muted-foreground hover:text-foreground hover:bg-muted focus-visible:ring-ring/50 absolute left-full ml-10 flex -translate-y-1/2 items-center justify-center rounded-md shadow-xs outline-none before:pointer-events-none before:absolute before:right-full before:h-0.5 before:w-10 before:bg-[var(--xy-edge-stroke-default)] focus-visible:ring-3 pointer-coarse:after:absolute pointer-coarse:after:-inset-3";
/** How far down the tile each way out of an If sits, in percent: Yes above, No below. */
const WAY_TOP = [28, 72];
/** How far down the tile the way out for when a step fails sits, in percent. */
const FAIL_TOP = 84;

function StepNode({ id, data, selected }: NodeProps<StepFlowNode>) {
  useTeamStepsVersion();
  const { node, status, jobCount, last, openWays, note, failWay } = data;
  const ways = branchesOfKind(node.kind);
  const look = nodeLook({ ...node, input: node.input });
  const addAfter = useContext(AddAfterContext);
  const brand = useContext(BrandContext);
  const nodeType = nodeTypeOf(node);
  const missing = status ? [] : missingSettings({ ...node, position: { x: 0, y: 0 } }, brand);
  const missingBrand = status || !nodeType ? [] : missingBrandOf(nodeType, node.input, brand);
  // A step such as Music Under Each Variant runs only once the team has set its music.
  const waitsFor = status || !nodeType ? null : passedOverWithout(nodeType, node.input, brand);
  const second = node.off
    ? "Turned off"
    : note
      ? note
      : jobCount && jobCount > 1 && status && status !== "pending" && ways.length === 0
        ? `${jobCount} ${node.kind === "clips" ? "clips" : "files"}`
        : missingBrand.length > 0
          ? `Needs your ${BRAND_WORDS[missingBrand[0]]}`
          : missing.length > 0
            ? "Needs settings"
            : waitsFor
              ? `Passed over until you add ${BRAND_WORDS[waitsFor]}`
              : look.kind;
  const agent = node.kind === "agent";
  return (
    <div className="relative" data-node={id}>
      <div
        className={cn(
          tile,
          "rounded-2xl",
          // The Agent box is wide, its name inside, so its three points have room below it.
          agent && "justify-start gap-2 px-3",
          selected && "picked-ring",
          status === "running" && "border-primary",
          status === "retrying" && "border-amber-500/70",
          status === "done" && "border-emerald-600/60",
          status === "failed" && "border-destructive",
          status === "skipped" && "opacity-50",
          node.off && "border-muted-foreground/40 border-dashed opacity-50",
        )}
        style={agent ? { width: AGENT_WIDTH } : undefined}
      >
        <Handle type="target" position={Position.Left} className={handle} />
        <look.icon
          className={cn(
            "size-8 shrink-0",
            look.tint,
            ways.length > 0 && "-translate-x-2",
            agent && "size-7",
          )}
          strokeWidth={1.6}
          aria-hidden="true"
        />
        {agent && (
          <span className="grid min-w-0 text-left leading-tight">
            <span className="truncate text-sm font-medium">{nodeTitle(node)}</span>
            <span
              className={cn(
                "truncate text-[11px]",
                missing.length > 0 ? "text-amber-700 dark:text-amber-400" : "text-muted-foreground",
              )}
            >
              {second}
            </span>
          </span>
        )}
        {status && status !== "pending" && (
          <span className="bg-card absolute -right-1.5 -bottom-1.5 rounded-full p-0.5">
            <StatusIcon status={status} />
          </span>
        )}
        {missing.length > 0 && (
          <span
            className="bg-card absolute -top-1.5 -right-1.5 rounded-full p-0.5 text-amber-600 dark:text-amber-400"
            title={
              missingBrand.length > 0
                ? `Add your team's ${missingBrand.map((key) => BRAND_WORDS[key]).join(" and ")} in Settings`
                : `Still needs: ${missing.join(", ")}`
            }
          >
            <TriangleAlert className="size-4" aria-hidden="true" />
          </span>
        )}
        {ways.length === 0 ? (
          <Handle type="source" position={Position.Right} className={handle} />
        ) : (
          // An If has a way out for the files that pass and one for the rest, each named.
          ways.map((way, index) => (
            <span key={way}>
              <span
                className="text-muted-foreground pointer-events-none absolute right-2 -translate-y-1/2 text-[10px] leading-none font-medium"
                style={{ top: `${WAY_TOP[index]}%` }}
              >
                {BRANCH_LABELS[way] ?? way}
              </span>
              <Handle
                id={way}
                type="source"
                position={Position.Right}
                className={handle}
                style={{ top: `${WAY_TOP[index]}%` }}
              />
            </span>
          ))
        )}
        {canFailOver(node.kind) && (
          // The way out for when the step fails, low on its right, in the colour of an error.
          // Always there, so lines can attach to it; seen only when it is used or chosen.
          // It comes after the usual way out: a line that names no way joins the first one.
          <span className={cn(!failWay && "pointer-events-none opacity-0")} aria-hidden={!failWay}>
            {failWay === "used" && (
              <span
                className="text-destructive pointer-events-none absolute right-2 -translate-y-1/2 text-[10px] leading-none font-medium"
                style={{ top: `${FAIL_TOP}%` }}
              >
                Fails
              </span>
            )}
            <Handle
              id={FAILURE_WAY}
              type="source"
              position={Position.Right}
              isConnectable={Boolean(failWay)}
              className="!border-background !bg-destructive !size-2.5 !border-2"
              style={{ top: `${FAIL_TOP}%` }}
              title="Drag to the step that runs when this one fails"
            />
          </span>
        )}
      </div>
      {last && addAfter && ways.length === 0 && (
        <button
          type="button"
          aria-label={`Add a step after ${nodeTitle(node)}`}
          onClick={(event) => {
            event.stopPropagation();
            addAfter(id);
          }}
          className={cn(plus, "top-1/2 size-7")}
        >
          <Plus className="size-4" aria-hidden="true" />
        </button>
      )}
      {addAfter &&
        ways.map(
          (way, index) =>
            openWays?.includes(way) && (
              <button
                key={way}
                type="button"
                aria-label={`Add a step after ${nodeTitle(node)}, on ${BRANCH_LABELS[way] ?? way}`}
                onClick={(event) => {
                  event.stopPropagation();
                  addAfter(id, way);
                }}
                className={cn(plus, "size-6")}
                style={{ top: `${WAY_TOP[index]}%` }}
              >
                <Plus className="size-3.5" aria-hidden="true" />
              </button>
            ),
        )}
      {agent ? (
        <AgentParts nodeId={id} input={node.input} toolLook={toolLook} />
      ) : (
        <div className={caption}>
          <span className="truncate text-sm font-medium">{nodeTitle(node)}</span>
          <span
            className={cn(
              "truncate text-xs",
              missing.length > 0 ? "text-amber-700 dark:text-amber-400" : "text-muted-foreground",
            )}
          >
            {second}
          </span>
        </div>
      )}
    </div>
  );
}

function TriggerNode({ id, data, selected }: NodeProps<TriggerFlowNode>) {
  const Icon = data.runKind ? RUN_TRIGGER_ICONS[data.runKind] : TRIGGER_ICONS[data.trigger.kind];
  const addAfter = useContext(AddAfterContext);
  return (
    <div className="relative" data-node={id} data-trigger>
      <div className={cn(tile, "rounded-l-[2.5rem] rounded-r-2xl", selected && "picked-ring")}>
        <Icon className={cn("size-8", TRIGGER_TINT)} strokeWidth={1.6} aria-hidden="true" />
        <Handle type="source" position={Position.Right} className={handle} />
      </div>
      {data.idle && addAfter && (
        <button
          type="button"
          aria-label={`Add a step after ${TRIGGER_LABELS[data.trigger.kind]}`}
          onClick={(event) => {
            event.stopPropagation();
            addAfter(id);
          }}
          className={cn(plus, "top-1/2 size-7")}
        >
          <Plus className="size-4" aria-hidden="true" />
        </button>
      )}
      <div className={caption}>
        <span className="truncate text-sm font-medium">
          {data.runKind ? RUN_TRIGGER_LABELS[data.runKind] : TRIGGER_LABELS[data.trigger.kind]}
        </span>
        <span className="text-muted-foreground line-clamp-2 text-xs">
          {data.summary ?? triggerSummary(data.trigger)}
        </span>
      </div>
    </div>
  );
}

export const nodeTypes = { step: StepNode, trigger: TriggerNode };

/** Set by the editor; absent on a run, where nothing can be inserted. */
export const InsertOnEdgeContext = createContext<((source: string, target: string) => void) | null>(
  null,
);

/**
 * How lines are drawn on every automation canvas: 2px in a muted tone, as on n8n's canvas.
 * The tone is strong enough to stand out from the canvas dots (WCAG's 3:1 for graphics). Given to React Flow's own edge colour settings.
 */
export const CANVAS_LINES = {
  "--xy-edge-stroke-default": "color-mix(in oklab, var(--muted-foreground) 80%, transparent)",
  "--xy-edge-stroke-width-default": "2",
  "--xy-edge-stroke-selected-default": "var(--foreground)",
  "--xy-connectionline-stroke-default": "var(--muted-foreground)",
  "--xy-connectionline-stroke-width-default": "2",
} as CSSProperties;

/** On a run, a line files went along: the colour of a finished step (its tile's border). */
const LINE_DONE = {
  light: "var(--color-emerald-600, oklch(0.596 0.145 163.225))",
  dark: "var(--color-emerald-400, oklch(0.765 0.177 163.223))",
};
/**
 * A line's colour on a run: the running colour into a step working now, the finished
 * colour where files went, otherwise the plain line colour (undefined).
 */
export function runLineColour(
  data: { passed?: number; running?: boolean } | undefined,
  dark: boolean,
): string | undefined {
  if (data?.running) return "var(--primary)";
  if (data?.passed) return dark ? LINE_DONE.dark : LINE_DONE.light;
  return undefined;
}

/** How long the dot on a line into a running step takes to go along it. */
const DOT_SECONDS = 1.6;
/** A line's colour while the pointer is on it. */
/** How long a line's buttons stay once the pointer leaves it, so the pointer can reach them. */
const LEAVE_DELAY = 300;
/** How far below the step a line that turns back dips, and how its corners round (n8n's). */
const BACK_DROP = 130;
const BACK_OFFSET = 40;
const BACK_RADIUS = 16;
/** React Flow lifts a chosen step to 1000; a line's buttons sit above even that. */
const TOOLS_LAYER = 1001;
/** A handle's width: a target closer than this to the left is not behind the step. */
const HANDLE_ROOM = 20;

type LineEnds = Pick<
  EdgeProps,
  "sourceX" | "sourceY" | "targetX" | "targetY" | "sourcePosition" | "targetPosition"
>;

/**
 * The path a line takes. A line that leaves a step's right side for a step further left
 * would curve back through the steps, so it dips below the step it leaves and comes back
 * along the bottom, in two rounded runs (the way n8n's canvas draws it). Its middle,
 * where its buttons and label go, is on the bottom run.
 */
export function linePath(ends: LineEnds): { segments: string[]; labelX: number; labelY: number } {
  const { sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition } = ends;
  if (sourcePosition !== Position.Right || sourceX - HANDLE_ROOM <= targetX) {
    const [path, labelX, labelY] = getBezierPath(ends);
    return { segments: [path], labelX, labelY };
  }
  const labelX = (sourceX + targetX) / 2;
  const labelY = Math.max(sourceY, targetY) + BACK_DROP;
  const [out] = getSmoothStepPath({
    sourceX,
    sourceY,
    targetX: labelX,
    targetY: labelY,
    sourcePosition,
    targetPosition: Position.Right,
    borderRadius: BACK_RADIUS,
    offset: BACK_OFFSET,
  });
  const [back] = getSmoothStepPath({
    sourceX: labelX,
    sourceY: labelY,
    targetX,
    targetY,
    sourcePosition: Position.Left,
    targetPosition,
    borderRadius: BACK_RADIUS,
    offset: BACK_OFFSET,
  });
  return { segments: [out, back], labelX, labelY };
}

/**
 * A line between two steps. In the editor, pointing at it (or choosing it) shows buttons
 * to put a step between the two or to remove the line, as on n8n's canvas.
 */
function FlowEdge({
  id,
  source,
  target,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  sourceHandleId,
  markerEnd,
  style,
  data,
  selected,
  deletable,
}: EdgeProps) {
  // The way for when a step fails is dashed, in the colour of an error.
  const failing = sourceHandleId === FAILURE_WAY;
  const insert = useContext(InsertOnEdgeContext);
  const { deleteElements, getNode } = useReactFlow<FlowNode>();
  const [hovered, setHovered] = useState(false);
  const leaving = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(leaving.current), []);
  const stay = () => {
    clearTimeout(leaving.current);
    setHovered(true);
  };
  const lineRef = useRef<SVGGElement>(null);
  const toolsRef = useRef<HTMLDivElement>(null);
  // Hidden only if, once the delay is over, the pointer is on neither the line nor its
  // buttons: the buttons appear under the pointer, and the browser can report leaving
  // one for the other in either order.
  const leave = () => {
    clearTimeout(leaving.current);
    leaving.current = setTimeout(() => {
      const on = (element: Element | null) => element?.matches(":hover") ?? false;
      if (!on(lineRef.current) && !on(toolsRef.current)) setHovered(false);
    }, LEAVE_DELAY);
  };
  // On a run: how many files went along this line, once the step before has finished,
  // and whether the step it leads to is working now.
  const { passed, running } = (data ?? {}) as { passed?: number; running?: boolean };
  const dark = useDark();
  const still = useReducedMotion();
  const { segments, labelX, labelY } = linePath({
    sourceX,
    sourceY,
    targetX,
    targetY,
    sourcePosition,
    targetPosition,
  });
  const lineStyle: CSSProperties = {
    ...style,
    // The same width on screen at every zoom, so lines do not thin out when zoomed out.
    vectorEffect: "non-scaling-stroke",
    ...(failing
      ? { stroke: "var(--destructive)", strokeDasharray: "6 5" }
      : running || passed
        ? { stroke: runLineColour({ passed, running }, dark) }
        : hovered && insert && !selected
          ? { stroke: LINE_HOVER }
          : {}),
  };
  const showTools = Boolean(insert) && (hovered || Boolean(selected));
  return (
    <>
      <g
        ref={lineRef}
        data-line={id}
        onPointerEnter={insert ? stay : undefined}
        onPointerLeave={insert ? leave : undefined}
      >
        {segments.map((path, index) => (
          <BaseEdge
            key={index}
            id={index === 0 ? id : `${id}-${index}`}
            path={path}
            interactionWidth={40}
            markerEnd={index === segments.length - 1 ? markerEnd : undefined}
            style={lineStyle}
          />
        ))}
        {running && !still && (
          // A dot going along the line, as in React Flow UI's animated SVG edge.
          <circle
            r={5}
            fill="var(--primary)"
            stroke="var(--background)"
            strokeWidth={2}
            data-dot={id}
            aria-hidden="true"
          >
            <animateMotion
              dur={`${DOT_SECONDS}s`}
              repeatCount="indefinite"
              path={segments.join(" ")}
            />
          </circle>
        )}
      </g>
      {insert && showTools && (
        <EdgeToolbar
          edgeId={id}
          x={labelX}
          y={labelY}
          isVisible
          // Above every line's wide grab area and every step, so its buttons can be pressed.
          style={{ zIndex: TOOLS_LAYER }}
        >
          <div
            ref={toolsRef}
            role="group"
            aria-label={`Line from ${endTitle(getNode(source))} to ${endTitle(getNode(target))}`}
            onPointerEnter={stay}
            onPointerLeave={leave}
            className="nodrag nopan bg-card flex items-center gap-1.5 rounded-lg p-0.5 shadow-md"
          >
            <button
              type="button"
              aria-label="Add a step here"
              title="Add a step here"
              onClick={() => insert(source, target)}
              className={lineButton}
            >
              <Plus className="size-4" aria-hidden="true" />
            </button>
            {deletable !== false && (
              <button
                type="button"
                aria-label="Remove this line"
                title="Remove this line"
                onClick={() => void deleteElements({ edges: [{ id }] })}
                className={cn(lineButton, "hover:text-destructive")}
              >
                <Trash2 className="size-4" aria-hidden="true" />
              </button>
            )}
          </div>
        </EdgeToolbar>
      )}
      {!insert && passed !== undefined && (
        <EdgeLabelRenderer>
          <span
            data-passed={passed}
            style={{ transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)` }}
            className={cn(
              "bg-card absolute rounded-full px-1.5 py-px text-[10px] leading-4 font-medium tabular-nums shadow-xs",
              passed === 0 ? "text-muted-foreground" : "text-foreground",
            )}
          >
            {passed === 0 ? "none" : passed === 1 ? "1 file" : `${passed} files`}
          </span>
        </EdgeLabelRenderer>
      )}
    </>
  );
}

const lineButton =
  "text-muted-foreground hover:text-foreground hover:bg-muted focus-visible:ring-ring/50 flex size-7 items-center justify-center rounded-md outline-none focus-visible:ring-3 pointer-coarse:size-11";

/** What a line's end is called, for people using a screen reader. */
function endTitle(node: FlowNode | undefined): string {
  if (node?.type === "step") return nodeTitle(node.data.node);
  return node?.type === "trigger" ? "the trigger" : "a step";
}

/**
 * Room around the flow when it is fitted. React Flow 13 reads a plain number as pixels,
 * and a node's caption hangs below and beside its tile, so the sides and bottom get more.
 */
export const FIT_VIEW = {
  maxZoom: 1,
  padding: { x: "80px", top: "40px", bottom: "90px" },
} as const;

export const edgeTypes = { flow: FlowEdge };

/** How every line on the canvas is drawn: with an arrow showing which way files go. */
export function flowEdge<T extends { id: string; source: string; target: string }>(edge: T) {
  return { ...edge, type: "flow" as const, markerEnd: { type: MarkerType.ArrowClosed } };
}

/** A saved connection as the canvas holds it. The way out of an If becomes the handle it leaves by. */
export function canvasEdge({ id, source, target, branch }: AutomationEdge): Edge {
  return { id, source, target, ...(branch ? { sourceHandle: branch } : {}) };
}

/** A connection on the canvas as it is saved. */
export function savedEdge(edge: Edge): AutomationEdge {
  return {
    id: edge.id,
    source: edge.source,
    target: edge.target,
    ...(edge.sourceHandle ? { branch: edge.sourceHandle } : {}),
  };
}

/** The ways out of each If that nothing hangs off yet, by step id. */
export function openWaysOf(
  nodes: { id: string; kind: string }[],
  edges: AutomationEdge[],
): Map<string, string[]> {
  return new Map(
    nodes.flatMap((node) => {
      const ways = branchesOfKind(node.kind);
      if (ways.length === 0) return [];
      const used = edges.filter((edge) => edge.source === node.id).map((edge) => edge.branch);
      return [[node.id, ways.filter((way) => !used.includes(way))]];
    }),
  );
}

/** Where the trigger sits: one place to the left of the first step. */
export function triggerPosition(nodes: { position: { x: number; y: number } }[]) {
  if (nodes.length === 0) return { x: -NODE_GAP, y: 0 };
  const left = Math.min(...nodes.map((node) => node.position.x));
  const firsts = nodes.filter((node) => node.position.x === left);
  const y = firsts.reduce((sum, node) => sum + node.position.y, 0) / firsts.length;
  return { x: left - NODE_GAP, y };
}

/**
 * Lines from the trigger to every step that nothing else feeds. With several triggers,
 * `starts` says which steps each one starts, and those lines can be chosen and deleted
 * like any other.
 */
export function triggerEdges(
  nodeIds: string[],
  edges: { target: string }[],
  starts?: Map<string, string[]>,
): Edge[] {
  if (starts && starts.size > 1) {
    const known = new Set(nodeIds);
    return [...starts].flatMap(([triggerId, ids]) =>
      ids
        .filter((id) => known.has(id))
        .map((id) => flowEdge({ id: `${triggerId}>${id}`, source: triggerId, target: id })),
    );
  }
  const fed = new Set(edges.map((edge) => edge.target));
  return nodeIds
    .filter((id) => !fed.has(id))
    .map((id) =>
      flowEdge({
        id: `${TRIGGER_ID}>${id}`,
        source: TRIGGER_ID,
        target: id,
        deletable: false,
        selectable: false,
        focusable: false,
      }),
    );
}

/**
 * Where each trigger sits: one place left of the steps it starts, level with their
 * middle, and a trigger that starts nothing below the others. Triggers that would land
 * on the same spot are stacked.
 */
export function triggerPositions(
  triggerIds: string[],
  nodes: { id: string; position: { x: number; y: number } }[],
  starts: Map<string, string[]>,
): Map<string, { x: number; y: number }> {
  const places = new Map<string, { x: number; y: number }>();
  if (triggerIds.length <= 1) {
    for (const id of triggerIds) places.set(id, triggerPosition(nodes));
    return places;
  }
  const left = nodes.length ? Math.min(...nodes.map((node) => node.position.x)) : 0;
  const taken: { x: number; y: number }[] = [];
  const free = (place: { x: number; y: number }) => {
    let y = place.y;
    while (taken.some((other) => other.x === place.x && Math.abs(other.y - y) < 120)) y += 150;
    const spot = { x: place.x, y };
    taken.push(spot);
    return spot;
  };
  const idle: string[] = [];
  for (const id of triggerIds) {
    const started = nodes.filter((node) => (starts.get(id) ?? []).includes(node.id));
    if (started.length === 0) {
      idle.push(id);
      continue;
    }
    const x = Math.min(...started.map((node) => node.position.x)) - NODE_GAP;
    const y = started.reduce((sum, node) => sum + node.position.y, 0) / started.length;
    places.set(id, free({ x: Math.min(x, left - NODE_GAP), y }));
  }
  for (const id of idle) {
    const lowest = Math.max(0, ...nodes.map((node) => node.position.y), ...taken.map((p) => p.y));
    places.set(id, free({ x: left - NODE_GAP, y: lowest + 150 }));
  }
  return places;
}

/** Ids of the steps nothing follows. */
export function lastNodeIds(
  nodeIds: string[],
  edges: { source: string; sourceHandle?: string | null }[],
): Set<string> {
  // A step that only has a way for when it fails still offers to carry on.
  const feeding = new Set(
    edges.filter((edge) => edge.sourceHandle !== FAILURE_WAY).map((edge) => edge.source),
  );
  return new Set(nodeIds.filter((id) => !feeding.has(id)));
}
