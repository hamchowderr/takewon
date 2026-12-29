"use client";

import { api } from "@convex/_generated/api";
import {
  type AutomationNode,
  starterOf,
  type StarterTrigger,
  suggestedStarters,
} from "@takewon/automation-core";
import { useQuery } from "convex/react";
import Link from "next/link";

/**
 * On the Automations page: the ready-mades for what the team makes that it has not made
 * yet, each opening its preview on the New automation page.
 */
export function SuggestedTemplates({
  organizationId,
  automations,
}: {
  organizationId: string;
  automations: { trigger: StarterTrigger; nodes: AutomationNode[] }[];
}) {
  const goals = useQuery(api.storyboards.contentGoals.get, { organizationId });
  const made = new Set(automations.map((automation) => starterOf(automation)));
  const missing = suggestedStarters(goals?.kinds ?? []).filter((starter) => !made.has(starter.id));
  if (missing.length === 0) return null;
  return (
    <section className="grid content-start gap-3" aria-labelledby="for-what-you-make">
      <div className="grid gap-0.5">
        <h2 id="for-what-you-make" className="text-sm font-medium">
          Ready-made for what you make
        </h2>
        <p className="text-muted-foreground text-sm text-pretty">
          Picked for the content you told us about. See what each does before making it.
        </p>
      </div>
      <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {missing.map((starter) => (
          <li key={starter.id}>
            <Link
              href={`/automations/new?template=${starter.id}`}
              transitionTypes={["nav-forward"]}
              className="bg-surface hover:bg-muted focus-visible:ring-ring/50 grid gap-0.5 rounded-xl p-4 outline-none transition-colors focus-visible:ring-3"
            >
              <span className="text-sm font-medium">{starter.name}</span>
              <span className="text-muted-foreground line-clamp-2 text-sm">
                {starter.description}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
