"use client";

import {
  AGENT_MODELS,
  agentStepSettings,
  agentToolsOf,
  getNodeType,
} from "@takewon/automation-core";
import { Brain, History, type LucideIcon, Plus, Wrench } from "lucide-react";
import { createContext, useContext, useState } from "react";

import { cn } from "@/lib/utils";

/** A part of an Agent step shown on the canvas: its model, its memory, or one of its tools. */
export type AgentPart = { part: "model" } | { part: "memory" } | { part: "tools"; tool?: number };

/**
 * Set by the editor: opens the Agent step's settings at the part that was clicked. Absent
 * on a run's canvas, where the parts are only shown.
 */
export const AgentPartsContext = createContext<((nodeId: string, part: AgentPart) => void) | null>(
  null,
);

/** How many tools get a circle of their own; the rest share one that counts them. */
const SHOWN_TOOLS = 3;

type Circle = {
  key: string;
  label: string;
  title: string;
  icon: LucideIcon;
  /** The icon's colour; a tool takes its step's own. */
  tint?: string;
  part: AgentPart;
  /** A part not set yet: drawn faint, with a plus. */
  empty?: boolean;
};

/** The circles under an Agent step, in n8n's order: model, memory, then tools. */
/** How a step looks on the canvas, so a tool shows the same icon as the step it runs. */
export type ToolLook = (type: string) => { icon: LucideIcon; tint: string } | undefined;

export function agentCircles(input: Record<string, unknown>, toolLook?: ToolLook): Circle[] {
  const settings = agentStepSettings(input);
  const tools = agentToolsOf(input.tools);
  const fallback = AGENT_MODELS.find((model) => model.id === settings.fallbackModel);
  const circles: Circle[] = [
    {
      key: "model",
      label: "Model",
      title: fallback
        ? `Your team's model, then ${fallback.name} if it fails`
        : "Your team's model",
      icon: Brain,
      part: { part: "model" },
    },
    settings.memory
      ? {
          key: "memory",
          label: "Memory",
          title: "Remembers between runs of this automation",
          icon: History,
          part: { part: "memory" },
        }
      : {
          key: "memory",
          label: "Memory",
          title: "Remembers nothing between runs. Click to turn it on.",
          icon: History,
          part: { part: "memory" },
          empty: true,
        },
  ];
  tools.slice(0, SHOWN_TOOLS).forEach((tool, index) => {
    const title = getNodeType(tool.type)?.title ?? tool.name;
    const look = toolLook?.(tool.type);
    circles.push({
      key: `tool-${index}`,
      label: title,
      title: `Tool: ${title}`,
      icon: look?.icon ?? Wrench,
      tint: look?.tint,
      part: { part: "tools", tool: index },
    });
  });
  if (tools.length > SHOWN_TOOLS) {
    const more = tools.length - SHOWN_TOOLS;
    circles.push({
      key: "more-tools",
      label: `${more} more`,
      title: `${more} more tool${more === 1 ? "" : "s"}`,
      icon: Wrench,
      part: { part: "tools" },
    });
  } else if (tools.length === 0) {
    circles.push({
      key: "tools",
      label: "Tool",
      title: "No tools yet. Click to add one.",
      icon: Wrench,
      part: { part: "tools" },
      empty: true,
    });
  }
  return circles;
}

/** The three points on the bottom of the Agent box a part hangs from, n8n's labelled diamonds. */
export const AGENT_SLOTS = [
  { key: "model", label: "Model" },
  { key: "memory", label: "Memory" },
  { key: "tools", label: "Tools" },
] as const;

/** Width of the Agent box, in px. Wider than a step so its three points have room. */
export const AGENT_WIDTH = 176;
/** Where each point sits along the box's bottom, in px from its left. */
const SLOT_X = [36, 88, 140];
/** How far apart the parts' circles sit, centre to centre. */
const PART_GAP = 76;
/** How far below the box the lines start (under the points' labels) and end (the circles' tops). */
const LINE_TOP = 20;
const LINE_BOTTOM = 92;

function slotIndex(part: AgentPart): number {
  return AGENT_SLOTS.findIndex((slot) => slot.key === part.part);
}

/** A dashed curve from a point on the box down to a circle, drawn like n8n's sub-node lines. */
export function partLine(fromX: number, toX: number): string {
  const middle = (LINE_TOP + LINE_BOTTOM) / 2;
  return `M ${fromX} ${LINE_TOP} C ${fromX} ${middle}, ${toX} ${middle}, ${toX} ${LINE_BOTTOM}`;
}

/** Where each circle's centre sits, in px from the box's left, the row centred under the box. */
export function partCentres(count: number): number[] {
  return Array.from(
    { length: count },
    (_, index) => AGENT_WIDTH / 2 + (index - (count - 1) / 2) * PART_GAP,
  );
}

const diamond =
  "bg-card border-muted-foreground/70 block size-2 rotate-45 border-[1.5px] transition-transform duration-150 ease-out";

/**
 * The Agent step's model, memory and tools hanging under its box on the canvas, as n8n draws
 * them: a labelled point on the box for each kind, and a dashed curve from it to a circle for
 * each part. They belong to the step: they are not steps of their own and are not saved apart,
 * so they move with the box and cannot be joined to anything else.
 */
export function AgentParts({
  nodeId,
  input,
  toolLook,
}: {
  nodeId: string;
  input: Record<string, unknown>;
  toolLook?: ToolLook;
}) {
  const pick = useContext(AgentPartsContext);
  const [pointed, setPointed] = useState<string | null>(null);
  const circles = agentCircles(input, toolLook);
  const centres = partCentres(circles.length);
  const left = Math.min(0, centres[0] - 40);
  const right = Math.max(AGENT_WIDTH, centres[centres.length - 1] + 40);
  return (
    <div className="pointer-events-none absolute top-full left-0" style={{ width: AGENT_WIDTH }}>
      {AGENT_SLOTS.map((slot, index) => (
        <span
          key={slot.key}
          aria-hidden="true"
          className="absolute -top-1 flex -translate-x-1/2 flex-col items-center"
          style={{ left: SLOT_X[index] }}
        >
          <span className={diamond} />
          <span className="text-muted-foreground mt-1.5 text-[10px] leading-none">
            {slot.label}
          </span>
        </span>
      ))}
      <svg
        aria-hidden="true"
        className="absolute top-0 overflow-visible"
        style={{ left, width: right - left, height: LINE_BOTTOM }}
        viewBox={`${left} 0 ${right - left} ${LINE_BOTTOM}`}
      >
        {circles.map((circle, index) => (
          <path
            key={circle.key}
            data-part-line={circle.key}
            d={partLine(SLOT_X[slotIndex(circle.part)], centres[index])}
            fill="none"
            stroke={pointed === circle.key ? LINE_HOVER : "var(--xy-edge-stroke-default, #b1b1b7)"}
            strokeWidth={2}
            strokeDasharray="5 6"
            strokeLinecap="square"
            vectorEffect="non-scaling-stroke"
            className="transition-[stroke] duration-150"
          />
        ))}
      </svg>
      <ul aria-label="What this agent uses" className="absolute top-0 left-0">
        {circles.map((circle, index) => {
          const body = (
            <>
              <span className={cn(diamond, "-mb-1")} aria-hidden="true" />
              <span
                className={cn(
                  "bg-card flex size-11 items-center justify-center rounded-full shadow-[0_1px_2px_rgb(0_0_0/0.05),0_4px_10px_-3px_rgb(0_0_0/0.10)] transition-shadow duration-150",
                  circle.empty &&
                    "border-muted-foreground/40 border border-dashed bg-transparent shadow-none",
                )}
              >
                {circle.empty ? (
                  <Plus className="text-muted-foreground size-4" aria-hidden="true" />
                ) : (
                  <circle.icon
                    className={cn("size-5", circle.tint ?? "text-teal-700 dark:text-teal-400")}
                    strokeWidth={1.8}
                    aria-hidden="true"
                  />
                )}
              </span>
              <span
                className={cn(
                  "w-16 truncate text-center text-[11px] leading-tight",
                  circle.empty ? "text-muted-foreground/80" : "text-foreground/80",
                )}
              >
                {circle.label}
              </span>
            </>
          );
          const shape =
            "group/part pointer-events-auto absolute flex w-16 -translate-x-1/2 flex-col items-center gap-1";
          const place = { left: centres[index], top: LINE_BOTTOM - 4 };
          return (
            <li key={circle.key} data-part={circle.key}>
              {pick ? (
                <button
                  type="button"
                  title={circle.title}
                  aria-label={`${circle.label}: ${circle.title}`}
                  className={cn(
                    shape,
                    "nodrag focus-visible:ring-ring/50 rounded-lg outline-none focus-visible:ring-3 [&:hover>span:first-child]:scale-125 [&:hover>span:nth-child(2)]:shadow-md",
                  )}
                  style={place}
                  onPointerEnter={() => setPointed(circle.key)}
                  onPointerLeave={() => setPointed(null)}
                  onFocus={() => setPointed(circle.key)}
                  onBlur={() => setPointed(null)}
                  onClick={() => pick(nodeId, circle.part)}
                >
                  {body}
                </button>
              ) : (
                <span className={shape} style={place} title={circle.title}>
                  {body}
                </span>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** A line while it is pointed at: darker, on step lines and part lines alike. */
export const LINE_HOVER = "color-mix(in oklab, var(--foreground) 70%, var(--muted-foreground))";
