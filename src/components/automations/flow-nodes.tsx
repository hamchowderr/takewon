"use client";

import {
  type AutomationNode,
  type Brand,
  BRANCH_LABELS,
  BRAND_WORDS,
  branchesOfKind,
  canFailOver,
  FAILURE_WAY,
  missingBrandOf,
  missingSettings,
  nodeTypeOf,
  passedOverWithout,
} from "@takewon/automation-core";
import { Handle, type Node, type NodeProps, Position } from "@xyflow/react";
import { Plus, TriangleAlert } from "lucide-react";
import { createContext, useContext } from "react";

import {
  nodeTitle,
  RUN_TRIGGER_LABELS,
  type RunTriggerKind,
  type Trigger,
  TRIGGER_LABELS,
  triggerSummary,
} from "@/lib/automations";
import { cn } from "@/lib/utils";

import { type ShownStepStatus, StatusIcon } from "./run-status";
import { useTeamStepsVersion } from "@/lib/team-steps-sync";
import { AGENT_WIDTH, AgentParts } from "./agent-parts";
import { secondLine } from "./step-second-line";
import { RUN_TRIGGER_ICONS, TRIGGER_ICONS, TRIGGER_TINT, nodeLook, toolLook } from "./node-look";

type StepNodeData = {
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
type TriggerNodeData = {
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
  const needs = stepNeeds(node, status, useContext(BrandContext));
  const second = secondLine({ node, status, jobCount, note, ways, kindName: look.kind, ...needs });
  const tone =
    needs.missing.length > 0 ? "text-amber-700 dark:text-amber-400" : "text-muted-foreground";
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
          status && STATUS_TILE[status],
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
            <span className={cn("truncate text-[11px]", tone)}>{second}</span>
          </span>
        )}
        {status && status !== "pending" && (
          <span className="bg-card absolute -right-1.5 -bottom-1.5 rounded-full p-0.5">
            <StatusIcon status={status} />
          </span>
        )}
        {needs.missing.length > 0 && (
          <MissingMark missing={needs.missing} missingBrand={needs.missingBrand} />
        )}
        <WaysOut ways={ways} />
        {canFailOver(node.kind) && <FailWayOut failWay={failWay} />}
      </div>
      {addAfter && (
        <AddAfterButtons
          id={id}
          title={nodeTitle(node)}
          ways={ways}
          last={last}
          openWays={openWays}
          addAfter={addAfter}
        />
      )}
      {agent ? (
        <AgentParts nodeId={id} input={node.input} toolLook={toolLook} />
      ) : (
        <div className={caption}>
          <span className="truncate text-sm font-medium">{nodeTitle(node)}</span>
          <span className={cn("truncate text-xs", tone)}>{second}</span>
        </div>
      )}
    </div>
  );
}

/** The tile's edge for each status a step shows in a run. */
const STATUS_TILE: Partial<Record<ShownStepStatus, string>> = {
  running: "border-primary",
  retrying: "border-amber-500/70",
  done: "border-emerald-600/60",
  failed: "border-destructive",
  skipped: "opacity-50",
};

/** In the editor (no status), what a step still needs before it can run. */
function stepNeeds(node: StepNodeData["node"], status: ShownStepStatus | undefined, brand: Brand) {
  if (status) return { missing: [], missingBrand: [], waitsFor: null };
  const nodeType = nodeTypeOf(node);
  return {
    missing: missingSettings({ ...node, position: { x: 0, y: 0 } }, brand),
    missingBrand: nodeType ? missingBrandOf(nodeType, node.input, brand) : [],
    // A step such as Music Under Each Variant runs only once the team has set its music.
    waitsFor: nodeType ? passedOverWithout(nodeType, node.input, brand) : null,
  };
}

/** A warning in the tile's corner naming what the step still needs. */
function MissingMark({
  missing,
  missingBrand,
}: {
  missing: string[];
  missingBrand: (keyof typeof BRAND_WORDS)[];
}) {
  return (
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
  );
}

/** The step's way out, or for an If one named way out for the files that pass and one for the rest. */
function WaysOut({ ways }: { ways: readonly string[] }) {
  if (ways.length === 0)
    return <Handle type="source" position={Position.Right} className={handle} />;
  return ways.map((way, index) => (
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
  ));
}

/**
 * The way out for when the step fails, low on its right, in the colour of an error.
 * Always there, so lines can attach to it; seen only when it is used or chosen.
 * It comes after the usual way out: a line that names no way joins the first one.
 */
function FailWayOut({ failWay }: { failWay?: StepNodeData["failWay"] }) {
  return (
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
  );
}

/** In the editor, a "+" after a last step, and after each way out of an If nothing hangs off. */
function AddAfterButtons({
  id,
  title,
  ways,
  last,
  openWays,
  addAfter,
}: {
  id: string;
  title: string;
  ways: readonly string[];
  last?: boolean;
  openWays?: string[];
  addAfter: (nodeId: string, way?: string) => void;
}) {
  if (ways.length === 0) {
    if (!last) return null;
    return (
      <button
        type="button"
        aria-label={`Add a step after ${title}`}
        onClick={(event) => {
          event.stopPropagation();
          addAfter(id);
        }}
        className={cn(plus, "top-1/2 size-7")}
      >
        <Plus className="size-4" aria-hidden="true" />
      </button>
    );
  }
  return ways.map(
    (way, index) =>
      openWays?.includes(way) && (
        <button
          key={way}
          type="button"
          aria-label={`Add a step after ${title}, on ${BRANCH_LABELS[way] ?? way}`}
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
