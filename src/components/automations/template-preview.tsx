"use client";

import type { Starter } from "@takewon/automation-core";
import { ArrowLeft } from "lucide-react";
import { useId, useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { nodeTitle, triggerSummary } from "@/lib/automations";

import { FlowStrip } from "./flow-strip";

/** Steps in the order they run: left to right on the canvas, then top to bottom. */
function stepsInOrder(starter: Starter) {
  return [...starter.nodes].sort(
    (a, b) => a.position.x - b.position.x || a.position.y - b.position.y,
  );
}

/**
 * A ready-made automation, or an empty canvas, before anything is saved: what it does, when
 * it starts, its steps and a name. Only "Use this template" (or "Create") makes it.
 */
export function TemplatePreview({
  starter,
  disabled,
  onBack,
  onUse,
}: {
  starter: Starter | null;
  disabled: boolean;
  onBack: () => void;
  onUse: (name: string) => void;
}) {
  const nameId = useId();
  const [name, setName] = useState(starter?.name ?? "");
  const trimmed = name.trim();
  const steps = starter ? stepsInOrder(starter) : [];

  return (
    <section className="grid max-w-2xl grid-cols-1 gap-5" aria-labelledby={`${nameId}-title`}>
      <Button type="button" variant="ghost" size="sm" className="-ml-2 w-fit" onClick={onBack}>
        <ArrowLeft />
        Back to templates
      </Button>
      <div className="grid gap-1">
        <h2 id={`${nameId}-title`} className="text-lg font-semibold">
          {starter?.name ?? "Empty canvas"}
        </h2>
        <p className="text-muted-foreground text-sm">
          {starter?.description ??
            "No steps yet. It opens on the canvas, where you add the steps and when it starts."}
        </p>
      </div>
      {starter && (
        <>
          <FlowStrip
            trigger={starter.trigger}
            nodes={starter.nodes}
            edges={starter.edges}
            className="bg-muted/40 min-h-16 w-full justify-center overflow-hidden rounded-lg px-3 py-3"
          />
          <div className="grid gap-2">
            <h3 className="text-sm font-medium">What it does</h3>
            <ol className="text-muted-foreground grid list-decimal gap-1 pl-5 text-sm">
              <li>{triggerSummary(starter.trigger)}</li>
              {steps.map((node) => (
                <li key={node.id}>{nodeTitle(node)}</li>
              ))}
            </ol>
            <p className="text-muted-foreground text-xs">
              It is saved switched off. Every step can be changed on the canvas.
            </p>
          </div>
        </>
      )}
      <form
        className="grid gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          if (trimmed) onUse(trimmed);
        }}
      >
        <div className="grid gap-1.5">
          <Label htmlFor={nameId}>Name</Label>
          <Input
            id={nameId}
            value={name}
            placeholder="Such as Weekly Podcast Clips"
            autoFocus
            onChange={(event) => setName(event.target.value)}
          />
        </div>
        <div className="flex flex-wrap gap-2">
          <Button type="submit" disabled={disabled || !trimmed}>
            {starter ? "Use this template" : "Create"}
          </Button>
          <Button type="button" variant="ghost" onClick={onBack}>
            Cancel
          </Button>
        </div>
      </form>
    </section>
  );
}
