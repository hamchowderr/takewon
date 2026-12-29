"use client";

import { type AddedAfter, RECAP_POST_STEP } from "@takewon/automation-core";
import { PenLine, Search, X, Zap } from "lucide-react";
import type { RefObject } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { pickerGroups } from "@/lib/step-picker";

import { STEP_ICONS } from "./step-icons";
import { GROUP_ICONS } from "./node-look";

/** The step list's entry for another trigger, found by any of these words. */
const ANOTHER_TRIGGER = {
  title: "Another trigger",
  description: "Start this automation another way too: an upload, a schedule, a folder or a link.",
  match: ["another trigger", "trigger", "start", "starts it", "schedule", "webhook", "upload"],
};

/** Steps that come as a pair: the first reads the recording, the second writes from it. */
const PAIRS = [
  {
    title: "Recap post for LinkedIn",
    description:
      "Chapters and show notes reads what was said, then your agent writes a LinkedIn post that recaps it. The post shows on the run's page to copy. Nothing is posted for you.",
    match: ["recap", "recap post", "linkedin post", "summary", "write-up", "post"],
    first: "chapters",
    then: RECAP_POST_STEP,
  },
];

/** The editor's list of steps to add, with a search box and another trigger. */
export function StepPalette({
  searchRef,
  search,
  onSearch,
  onClose,
  onAddTrigger,
  onAddNode,
}: {
  searchRef: RefObject<HTMLInputElement | null>;
  search: string;
  onSearch: (text: string) => void;
  onClose: () => void;
  onAddTrigger: () => void;
  onAddNode: (type: string, then?: AddedAfter) => void;
}) {
  const query = search.trim().toLowerCase();
  const pairs = PAIRS.filter(
    (pair) => !query || pair.match.some((word) => word.includes(query) || query.includes(word)),
  );
  return (
    <div className="flex h-full min-h-0 flex-col lg:w-72">
      <div className="relative flex items-center gap-1 p-2">
        <Search
          className="text-muted-foreground pointer-events-none absolute top-1/2 left-4 size-4 -translate-y-1/2"
          aria-hidden="true"
        />
        <Input
          ref={searchRef}
          aria-label="Search steps"
          placeholder="Search steps"
          value={search}
          onChange={(event) => onSearch(event.target.value)}
          className="pl-8"
        />
        <Button variant="ghost" size="icon" className="shrink-0" onClick={onClose}>
          <X />
          <span className="sr-only">Close the list of steps</span>
        </Button>
      </div>
      <div className="max-h-80 flex-1 overflow-y-auto p-2 lg:max-h-none">
        {/* Another way to start it sits with the steps, like n8n's list, rather
          than as a button of its own on the canvas. */}
        {(!query || ANOTHER_TRIGGER.match.some((word) => word.includes(query))) && (
          <div className="mb-3">
            <h3 className="text-muted-foreground px-2 py-1 text-xs font-medium">Triggers</h3>
            <button
              type="button"
              title={ANOTHER_TRIGGER.description}
              onClick={onAddTrigger}
              className="hover:bg-background focus-visible:ring-ring/50 flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm outline-none focus-visible:ring-3"
            >
              <Zap className="text-muted-foreground size-4 shrink-0" aria-hidden="true" />
              <span className="truncate">{ANOTHER_TRIGGER.title}</span>
            </button>
          </div>
        )}
        {pairs.length > 0 && (
          <div className="mb-3">
            <h3 className="text-muted-foreground px-2 py-1 text-xs font-medium">
              Write from a recording
            </h3>
            {pairs.map((pair) => (
              <button
                key={pair.title}
                type="button"
                title={pair.description}
                onClick={() => onAddNode(pair.first, pair.then)}
                className="hover:bg-background focus-visible:ring-ring/50 flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm outline-none focus-visible:ring-3"
              >
                <PenLine className="text-muted-foreground size-4 shrink-0" aria-hidden="true" />
                <span className="truncate">{pair.title}</span>
              </button>
            ))}
          </div>
        )}
        {pickerGroups().map(({ group, label, types }) => {
          const matches = types.filter(
            (nodeType) =>
              !query ||
              nodeType.title.toLowerCase().includes(query) ||
              nodeType.description.toLowerCase().includes(query),
          );
          if (matches.length === 0) return null;
          const GroupIcon = GROUP_ICONS[group];
          return (
            <div key={group} className="mb-3">
              <h3 className="text-muted-foreground px-2 py-1 text-xs font-medium">{label}</h3>
              {matches.map((nodeType) => {
                const Icon = STEP_ICONS[nodeType.type.replace(/^step:/, "")] ?? GroupIcon;
                return (
                  <button
                    key={nodeType.type}
                    type="button"
                    title={nodeType.description}
                    onClick={() => onAddNode(nodeType.type)}
                    className="hover:bg-background focus-visible:ring-ring/50 flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm outline-none focus-visible:ring-3"
                  >
                    <Icon className="text-muted-foreground size-4 shrink-0" aria-hidden="true" />
                    <span className="truncate">{nodeType.title}</span>
                  </button>
                );
              })}
            </div>
          );
        })}
      </div>
    </div>
  );
}
