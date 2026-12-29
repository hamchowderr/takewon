"use client";

import type { Id } from "@convex/_generated/dataModel";
import { type Starter } from "@takewon/automation-core";
import { ArrowRight, Check } from "lucide-react";
import { useRouter } from "next/navigation";

import { FlowStrip } from "@/components/automations/flow-strip";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { cn } from "@/lib/utils";

export const tile =
  "choice-tile focus-visible:ring-ring/50 flex items-center gap-3 rounded-xl p-3.5 text-left focus-visible:ring-3 disabled:pointer-events-none disabled:opacity-60";

export const posthogConfigured = Boolean(
  process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN && process.env.NEXT_PUBLIC_POSTHOG_HOST,
);

export type Made = {
  starterId: string;
  name: string;
  automationId: Id<"automations"> | null;
  on: boolean;
  problem: string | null;
};

// Steps that pick something with AI once per video; every other step is plain editing.
const usesAi = (starter: Starter) =>
  starter.nodes.some((node) => node.kind === "moments" || node.kind === "chapters");

/** The tick at the end of a picked tile, so a choice reads at a glance. */
export function Picked({ on }: { on: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "bg-primary text-primary-foreground grid size-5 shrink-0 place-items-center rounded-full transition-[opacity,transform] duration-150 motion-reduce:transition-none",
        on ? "scale-100 opacity-100" : "scale-75 opacity-0",
      )}
    >
      <Check className="size-3" strokeWidth={3} />
    </span>
  );
}

export function Heading({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="space-y-2">
      <h1 className="text-3xl font-bold text-balance">{title}</h1>
      <p className="text-muted-foreground text-pretty">{children}</p>
    </div>
  );
}

/** One ready-made to tick on the "Suggest these on your uploads" screen. */
export function SuggestedRow({
  starter,
  on,
  added = false,
  onToggle,
}: {
  starter: Starter;
  on: boolean;
  /** The team has it already, from an earlier time through setting up: ticked and kept. */
  added?: boolean;
  onToggle: () => void;
}) {
  const id = `suggested-${starter.id}`;
  return (
    <label
      htmlFor={id}
      title={starter.description}
      className={cn(
        "bg-surface hover:bg-muted flex cursor-pointer items-center gap-3 rounded-xl px-4 py-3 transition-colors",
        (on || added) && "bg-primary/10 hover:bg-primary/15",
        added && "cursor-default",
      )}
    >
      <Checkbox id={id} checked={on || added} disabled={added} onCheckedChange={onToggle} />
      <span className="grid min-w-0 flex-1 gap-0.5">
        <span className="flex flex-wrap items-baseline gap-x-2 text-sm font-medium">
          {starter.name}
          {added && (
            <span className="text-muted-foreground text-xs font-normal">Added already</span>
          )}
          {usesAi(starter) && (
            <span className="text-muted-foreground text-xs font-normal">AI picks the moments</span>
          )}
        </span>
        <span className="text-muted-foreground truncate text-sm">{starter.description}</span>
      </span>
      <FlowStrip
        trigger={starter.trigger}
        nodes={starter.nodes}
        edges={starter.edges}
        size="sm"
        className="hidden shrink-0 sm:flex"
      />
    </label>
  );
}

/** What the turn-on screen made: each one on, or made but off with the reason. */
export function MadeList({ made }: { made: Made[] }) {
  if (made.length === 0) return null;
  const on = made.filter((each) => each.on);
  const off = made.filter((each) => !each.on);
  return (
    <ul className="grid gap-1.5 text-sm" aria-label="Your automations">
      {on.map((each) => (
        <li key={each.starterId} className="flex items-center gap-2">
          <span className="bg-emerald-600 size-2 rounded-full" aria-hidden="true" />
          <span>
            <span className="font-medium">{each.name}</span> is ready for your uploads
          </span>
        </li>
      ))}
      {off.map((each) => (
        <li key={each.starterId} className="flex items-start gap-2">
          <span
            className="bg-muted-foreground/50 mt-1.5 size-2 shrink-0 rounded-full"
            aria-hidden="true"
          />
          <span>
            <span className="font-medium">{each.name}</span> is made but off.{" "}
            <span className="text-muted-foreground">{each.problem}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}

/**
 * The last screen for a team that set up without a toolkit: what is switched on, and that
 * it all starts once a toolkit is connected, since uploads are kept in the toolkit's storage.
 */
export function ToolkitNext({ made, onFinish }: { made: Made[]; onFinish: () => void }) {
  const router = useRouter();
  return (
    <>
      <Heading title="Connect A Toolkit When You're Ready">
        Uploads and finished files are kept in your toolkit&apos;s storage, so recordings go in once
        one is connected.
        {made.some((each) => each.on) &&
          " The automations you switched on then start on them by themselves."}{" "}
        Connect it any time in Settings, under Toolkit.
      </Heading>
      <MadeList made={made} />
      <div className="flex flex-wrap justify-end gap-3">
        <Button variant="ghost" onClick={() => router.replace("/settings/toolkit")}>
          Connect A Toolkit
        </Button>
        <Button onClick={onFinish}>
          Go to the dashboard
          <ArrowRight />
        </Button>
      </div>
    </>
  );
}
