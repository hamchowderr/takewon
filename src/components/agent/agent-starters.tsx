"use client";

import { ArrowUpRight, type LucideIcon } from "lucide-react";

export type Starter = { icon: LucideIcon; label: string; prompt: string };

/**
 * What to ask first, as rows with an icon (Notion AI, Copilot Studio), in place of pill
 * buttons: each row sends its prompt.
 */
export function AgentStarters({
  starters,
  onPick,
  label = "Things to ask",
}: {
  starters: readonly Starter[];
  onPick: (prompt: string) => void;
  label?: string;
}) {
  if (starters.length === 0) return null;
  return (
    <ul aria-label={label} className="flex w-full flex-col gap-0.5">
      {starters.map((starter) => {
        const Icon = starter.icon;
        return (
          <li key={starter.prompt}>
            <button
              type="button"
              onClick={() => onPick(starter.prompt)}
              className="group hover:bg-surface-hover focus-visible:ring-ring/50 flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left text-sm transition-colors outline-none focus-visible:ring-3"
            >
              <Icon className="text-muted-foreground size-4 shrink-0" aria-hidden="true" />
              <span className="min-w-0 flex-1 truncate">{starter.label}</span>
              <ArrowUpRight
                className="text-muted-foreground size-4 shrink-0 opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100"
                aria-hidden="true"
              />
            </button>
          </li>
        );
      })}
    </ul>
  );
}
