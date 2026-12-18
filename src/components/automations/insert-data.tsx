"use client";

import { type AutomationNode, insertGroups, type LastRunData } from "@takewon/automation-core";
import { useQuery } from "convex/react";

import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import { nodeTitle } from "@/lib/automations";

type NodeContent = Omit<AutomationNode, "position">;

export interface InsertSource {
  /** The automation being edited; its latest runs and tests give the values. Absent before it is saved. */
  automationId?: string;
  /** The steps that run before this one, nearest first. */
  before: NodeContent[];
  /** Whether the automation's start hands over a file. */
  startGivesFile: boolean;
}

/** The automation's last run, as Insert data shows it. Null before it has run. */
export function useLastRun(automationId: string | undefined): LastRunData | null {
  return (
    useQuery(
      api.automations.insertData.lastRun,
      automationId ? { automationId: automationId as Id<"automations"> } : "skip",
    ) ?? null
  );
}

/**
 * Everything a prompt can read, grouped by where it comes from, each with its value from
 * the last run. Clicking a row puts its placeholder in the prompt where the cursor was.
 */
export function InsertData({
  id,
  source,
  last,
  onPick,
}: {
  id: string;
  source: InsertSource;
  last: LastRunData | null;
  onPick: (read: string) => void;
}) {
  const groups = insertGroups({
    before: source.before.map((node) => ({ ...node, title: nodeTitle(node) })),
    startGivesFile: source.startGivesFile,
    last,
  });
  return (
    <div id={id} className="bg-muted/50 flex flex-col gap-3 rounded-lg p-3">
      <p className="text-muted-foreground text-xs text-pretty">
        {last
          ? "Values from the latest runs and tests. Click one to put it in the prompt."
          : "Click one to put it in the prompt. Values show here once the automation has run."}
      </p>
      {groups.map((group) => (
        <section key={group.title} aria-label={group.title} className="flex flex-col gap-0.5">
          <h3 className="px-2 text-xs font-medium">{group.title}</h3>
          <ul className="flex flex-col">
            {group.rows.map((row) => (
              <li key={row.read}>
                <button
                  type="button"
                  className="hover:bg-background focus-visible:bg-background focus-visible:ring-ring/50 flex w-full min-w-0 flex-col rounded-md px-2 py-1.5 text-left text-sm outline-none focus-visible:ring-3"
                  onClick={() => onPick(row.read)}
                >
                  <span>{row.label}</span>
                  {row.value && (
                    <span className="text-muted-foreground truncate text-xs">{row.value}</span>
                  )}
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
