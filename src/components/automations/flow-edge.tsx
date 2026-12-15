import { FAILURE_WAY } from "@takewon/automation-core";
import {
  BaseEdge,
  EdgeLabelRenderer,
  type EdgeProps,
  EdgeToolbar,
  getBezierPath,
  getSmoothStepPath,
  Position,
  useReactFlow,
} from "@xyflow/react";
import { Plus, Trash2 } from "lucide-react";
import { useReducedMotion } from "motion/react";
import { type CSSProperties, createContext, useContext, useEffect, useRef, useState } from "react";
import { nodeTitle } from "@/lib/automations";
import { useDark } from "@/lib/use-dark";
import { cn } from "@/lib/utils";
import { LINE_HOVER } from "./agent-parts";
import { type FlowNode } from "./flow-nodes";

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
 * Whether the pointer is on a line or on its buttons. Hidden only if, once the delay is
 * over, the pointer is on neither: the buttons appear under the pointer, and the browser
 * can report leaving one for the other in either order.
 */
function useLineHover() {
  const [hovered, setHovered] = useState(false);
  const leaving = useRef<ReturnType<typeof setTimeout>>(undefined);
  const lineRef = useRef<SVGGElement>(null);
  const toolsRef = useRef<HTMLDivElement>(null);
  useEffect(() => () => clearTimeout(leaving.current), []);
  const stay = () => {
    clearTimeout(leaving.current);
    setHovered(true);
  };
  const leave = () => {
    clearTimeout(leaving.current);
    leaving.current = setTimeout(() => {
      const on = (element: Element | null) => element?.matches(":hover") ?? false;
      if (!on(lineRef.current) && !on(toolsRef.current)) setHovered(false);
    }, LEAVE_DELAY);
  };
  return { hovered, stay, leave, lineRef, toolsRef };
}

/** A line's own colour: dashed red for a failing way, the run's colour, or the hover tone. */
export function lineTone(
  line: { failing: boolean; passed?: number; running?: boolean; pointed: boolean },
  dark: boolean,
): CSSProperties {
  if (line.failing) return { stroke: "var(--destructive)", strokeDasharray: "6 5" };
  if (line.running || line.passed) return { stroke: runLineColour(line, dark) };
  return line.pointed ? { stroke: LINE_HOVER } : {};
}

/** A dot going along the line, as in React Flow UI's animated SVG edge. */
function RunDot({ id, path }: { id: string; path: string }) {
  return (
    <circle
      r={5}
      fill="var(--primary)"
      stroke="var(--background)"
      strokeWidth={2}
      data-dot={id}
      aria-hidden="true"
    >
      <animateMotion dur={`${DOT_SECONDS}s`} repeatCount="indefinite" path={path} />
    </circle>
  );
}

/** How many files went along a line on a run. */
function PassedLabel({ passed, x, y }: { passed: number; x: number; y: number }) {
  return (
    <EdgeLabelRenderer>
      <span
        data-passed={passed}
        style={{ transform: `translate(-50%, -50%) translate(${x}px, ${y}px)` }}
        className={cn(
          "bg-card absolute rounded-full px-1.5 py-px text-[10px] leading-4 font-medium tabular-nums shadow-xs",
          passed === 0 ? "text-muted-foreground" : "text-foreground",
        )}
      >
        {passed === 0 ? "none" : passed === 1 ? "1 file" : `${passed} files`}
      </span>
    </EdgeLabelRenderer>
  );
}

/** The buttons on a line in the editor: put a step between the two, or remove the line. */
function LineTools({
  id,
  x,
  y,
  label,
  toolsRef,
  onStay,
  onLeave,
  onInsert,
  deletable,
}: {
  id: string;
  x: number;
  y: number;
  label: string;
  toolsRef: React.RefObject<HTMLDivElement | null>;
  onStay: () => void;
  onLeave: () => void;
  onInsert: () => void;
  deletable: boolean;
}) {
  const { deleteElements } = useReactFlow<FlowNode>();
  return (
    <EdgeToolbar
      edgeId={id}
      x={x}
      y={y}
      isVisible
      // Above every line's wide grab area and every step, so its buttons can be pressed.
      style={{ zIndex: TOOLS_LAYER }}
    >
      <div
        ref={toolsRef}
        role="group"
        aria-label={label}
        onPointerEnter={onStay}
        onPointerLeave={onLeave}
        className="nodrag nopan bg-card flex items-center gap-1.5 rounded-lg p-0.5 shadow-md"
      >
        <button
          type="button"
          aria-label="Add a step here"
          title="Add a step here"
          onClick={onInsert}
          className={lineButton}
        >
          <Plus className="size-4" aria-hidden="true" />
        </button>
        {deletable && (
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
  );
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
  const insert = useContext(InsertOnEdgeContext);
  const { getNode } = useReactFlow<FlowNode>();
  const { hovered, stay, leave, lineRef, toolsRef } = useLineHover();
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
    ...lineTone(
      {
        // The way for when a step fails is dashed, in the colour of an error.
        failing: sourceHandleId === FAILURE_WAY,
        passed,
        running,
        pointed: hovered && Boolean(insert) && !selected,
      },
      dark,
    ),
  };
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
        {running && !still && <RunDot id={id} path={segments.join(" ")} />}
      </g>
      {insert && (hovered || selected) && (
        <LineTools
          id={id}
          x={labelX}
          y={labelY}
          label={`Line from ${endTitle(getNode(source))} to ${endTitle(getNode(target))}`}
          toolsRef={toolsRef}
          onStay={stay}
          onLeave={leave}
          onInsert={() => insert(source, target)}
          deletable={deletable !== false}
        />
      )}
      {!insert && passed !== undefined && <PassedLabel passed={passed} x={labelX} y={labelY} />}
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
