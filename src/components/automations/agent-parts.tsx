"use client";

import {
  AGENT_MODELS,
  agentStepSettings,
  agentToolsOf,
  getNodeType,
} from "@takewon/automation-core";
import { BrainCircuit, Cpu, type LucideIcon, Plus, Wrench } from "lucide-react";
import { createContext, useContext } from "react";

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
  part: AgentPart;
  /** A part not set yet: drawn faint, with a plus. */
  empty?: boolean;
};

/** The circles under an Agent step, in n8n's order: model, memory, then tools. */
export function agentCircles(input: Record<string, unknown>): Circle[] {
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
      icon: Cpu,
      part: { part: "model" },
    },
    settings.memory
      ? {
          key: "memory",
          label: "Memory",
          title: "Remembers between runs of this automation",
          icon: BrainCircuit,
          part: { part: "memory" },
        }
      : {
          key: "memory",
          label: "Memory",
          title: "Remembers nothing between runs. Click to turn it on.",
          icon: BrainCircuit,
          part: { part: "memory" },
          empty: true,
        },
  ];
  tools.slice(0, SHOWN_TOOLS).forEach((tool, index) => {
    const title = getNodeType(tool.type)?.title ?? tool.name;
    circles.push({
      key: `tool-${index}`,
      label: title,
      title: `Tool: ${title}`,
      icon: Wrench,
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

/**
 * The Agent step's model, memory and tools, as small circles hanging under its box on the
 * canvas. They belong to the step: they are not steps of their own and are not saved apart.
 */
export function AgentParts({ nodeId, input }: { nodeId: string; input: Record<string, unknown> }) {
  const pick = useContext(AgentPartsContext);
  const circles = agentCircles(input);
  return (
    <ul
      aria-label="What this agent uses"
      className="absolute top-full left-1/2 mt-14 flex -translate-x-1/2 gap-2"
    >
      {circles.map((circle) => {
        const body = (
          <>
            <span
              aria-hidden="true"
              className="absolute bottom-full left-1/2 h-3 border-l border-dashed border-[var(--xy-edge-stroke-default,#b1b1b7)]"
            />
            <span
              className={cn(
                "bg-card flex size-10 items-center justify-center rounded-full shadow-[0_1px_2px_rgb(0_0_0/0.05),0_4px_10px_-3px_rgb(0_0_0/0.10)]",
                circle.empty && "border-muted-foreground/40 border border-dashed bg-transparent shadow-none",
              )}
            >
              {circle.empty ? (
                <Plus className="text-muted-foreground size-4" aria-hidden="true" />
              ) : (
                <circle.icon
                  className="size-4 text-teal-700 dark:text-teal-400"
                  strokeWidth={1.8}
                  aria-hidden="true"
                />
              )}
            </span>
            <span
              className={cn(
                "w-14 truncate text-center text-[11px] leading-tight",
                circle.empty ? "text-muted-foreground/80" : "text-muted-foreground",
              )}
            >
              {circle.label}
            </span>
          </>
        );
        const shape = "relative flex flex-col items-center gap-1 pt-3";
        return (
          <li key={circle.key}>
            {pick ? (
              <button
                type="button"
                title={circle.title}
                aria-label={`${circle.label}: ${circle.title}`}
                className={cn(
                  shape,
                  "nodrag focus-visible:ring-ring/50 rounded-lg outline-none focus-visible:ring-3 [&:hover>span:nth-child(2)]:shadow-md",
                )}
                onClick={() => pick(nodeId, circle.part)}
              >
                {body}
              </button>
            ) : (
              <span className={shape} title={circle.title}>
                {body}
              </span>
            )}
          </li>
        );
      })}
    </ul>
  );
}
