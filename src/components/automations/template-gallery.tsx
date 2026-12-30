"use client";

import {
  followsLine,
  searchStarters,
  type Starter,
  STARTER_CATEGORIES,
  type StarterCategory,
  STARTERS,
} from "@takewon/automation-core";
import { Plus, Search } from "lucide-react";
import { useId, useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

import { FlowStrip } from "./flow-strip";
import { TemplatePreview } from "./template-preview";

const card =
  "min-w-0 hover:bg-muted focus-visible:ring-ring/50 flex flex-col gap-3 rounded-xl bg-surface p-4 text-left outline-none transition-colors focus-visible:ring-3 disabled:pointer-events-none disabled:opacity-60";

function TemplateCard({
  starter,
  disabled,
  onPick,
}: {
  starter: Starter;
  disabled: boolean;
  onPick: () => void;
}) {
  const followsId = useId();
  const follows = followsLine(starter);
  return (
    // The "Runs after" line names other ready-mades, so it describes the card rather than
    // naming it: otherwise a search for one ready-made would also find its follow-ons.
    <button
      type="button"
      className={card}
      disabled={disabled}
      onClick={onPick}
      aria-describedby={follows ? followsId : undefined}
    >
      <FlowStrip
        trigger={starter.trigger}
        nodes={starter.nodes}
        edges={starter.edges}
        className="bg-muted/40 min-h-16 w-full justify-center overflow-hidden rounded-lg px-3 py-3"
      />
      <span className="grid gap-0.5">
        <span className="text-sm font-medium">{starter.name}</span>
        <span className="text-muted-foreground line-clamp-2 text-sm">{starter.description}</span>
        {follows && (
          <span id={followsId} aria-hidden="true" className="text-muted-foreground mt-1 text-xs">
            {follows}
          </span>
        )}
      </span>
    </button>
  );
}

const chip =
  "focus-visible:ring-ring/50 rounded-full px-3 py-1.5 text-sm outline-none transition-colors focus-visible:ring-3";

/**
 * Every ready-made automation, sorted by what it is for. Nothing is left out: "All"
 * shows each category in turn, and a category or a search narrows the same list.
 * Picking one shows its preview with a name; only "Use this template" makes it.
 */
export function TemplateGallery({
  disabled = false,
  emptyCanvas = true,
  suggested = [],
  initial,
  onPreview,
  onCreate,
}: {
  disabled?: boolean;
  /** The ready-mades for what the team makes, shown first. */
  suggested?: Starter[];
  /** A ready-made to open the preview of straight away. */
  initial?: Starter;
  /** Off where the page header already has a "New automation" button. */
  emptyCanvas?: boolean;
  /** Told when a preview opens or closes, so nothing else starts over it. */
  onPreview?: (open: boolean) => void;
  /** Makes the automation: from a ready-made, or empty when `starter` is null. */
  onCreate: (starter: Starter | null, name: string) => void;
}) {
  const [category, setCategory] = useState<StarterCategory | "all">("all");
  const [query, setQuery] = useState("");
  // The ready-made being previewed: null is an empty canvas, undefined is the list.
  const [previewing, setPreviewing] = useState<Starter | null | undefined>(initial);
  const preview = (starter: Starter | null | undefined) => {
    setPreviewing(starter);
    onPreview?.(starter !== undefined);
  };
  // Several-step workflows first, then single steps, within each category.
  const ordered = [...STARTERS].sort(
    (a, b) => Number(a.group === "recipe") - Number(b.group === "recipe"),
  );
  const inCategory = (starter: Starter) => category === "all" || starter.category === category;
  // A search shows one list, best match first; otherwise the categories in turn, with the
  // ones for what the team makes before them.
  const shown: { id: string; label: string; starters: Starter[] }[] = query.trim()
    ? [
        {
          id: "matches",
          label: "Best matches",
          starters: searchStarters(query, ordered).filter(inCategory),
        },
      ]
    : [
        ...(category === "all"
          ? [{ id: "for-you", label: "For what you make", starters: suggested }]
          : []),
        ...STARTER_CATEGORIES.filter((c) => category === "all" || c.id === category).map((c) => ({
          ...c,
          starters: ordered.filter((starter) => starter.category === c.id),
        })),
      ];
  const sections = shown.filter((c) => c.starters.length > 0);

  if (previewing !== undefined) {
    return (
      <TemplatePreview
        key={previewing?.id ?? "empty"}
        starter={previewing}
        disabled={disabled}
        onBack={() => preview(undefined)}
        onUse={(name) => onCreate(previewing, name)}
      />
    );
  }

  return (
    <div className="grid grid-cols-1 gap-6">
      <div className="grid grid-cols-1 gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div
            className="relative min-w-0 flex-1 basis-56 sm:max-w-sm"
            data-tour-step-id="tour-new-search"
          >
            <Search
              className="text-muted-foreground pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2"
              aria-hidden="true"
            />
            <Input
              type="search"
              aria-label="Find a ready-made automation"
              placeholder="Search, such as podcast"
              className="pl-8"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </div>
          {emptyCanvas && (
            <Button
              type="button"
              variant="outline"
              className="ml-auto"
              data-tour-step-id="tour-new-empty"
              disabled={disabled}
              onClick={() => preview(null)}
            >
              <Plus />
              Empty canvas
            </Button>
          )}
        </div>
        <div
          role="group"
          aria-label="Category"
          data-tour-step-id="tour-new-categories"
          className="flex flex-wrap gap-1.5"
        >
          {[{ id: "all" as const, label: "All" }, ...STARTER_CATEGORIES].map((c) => {
            const count =
              c.id === "all"
                ? STARTERS.length
                : STARTERS.filter((starter) => starter.category === c.id).length;
            const on = category === c.id;
            return (
              <button
                key={c.id}
                type="button"
                aria-pressed={on}
                className={cn(chip, "choice-chip", !on && "bg-surface")}
                onClick={() => setCategory(c.id)}
              >
                {c.label} <span className="text-muted-foreground font-normal">{count}</span>
              </button>
            );
          })}
        </div>
      </div>

      {sections.length === 0 ? (
        <p className="text-muted-foreground text-sm">
          Nothing ready-made matches that. Start from an empty canvas, or ask the agent to build it.
        </p>
      ) : (
        sections.map((c) => (
          <section
            key={c.id}
            className="reveal grid grid-cols-1 gap-3"
            aria-labelledby={`starters-${c.id}`}
          >
            <h3 id={`starters-${c.id}`} className="text-sm font-medium">
              {c.label} <span className="text-muted-foreground">{c.starters.length}</span>
            </h3>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {c.starters.map((starter) => (
                <TemplateCard
                  key={starter.id}
                  starter={starter}
                  disabled={disabled}
                  onPick={() => preview(starter)}
                />
              ))}
            </div>
          </section>
        ))
      )}
    </div>
  );
}
