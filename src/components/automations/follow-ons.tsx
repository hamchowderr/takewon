"use client";

import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import { type Starter, STARTERS } from "@takewon/automation-core";
import { useMutation, useQuery } from "convex/react";
import { Plus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { errorMessage } from "@/lib/catalog";
import { cn } from "@/lib/utils";

import { FlowStrip } from "./flow-strip";

type FollowOns = {
  following: {
    automationId: Id<"automations">;
    name: string;
    enabled: boolean;
    when: "done" | "failed" | "either";
  }[];
  suggestions: string[];
};

/** The ready-made follow-ons named by id, in the order given. */
function suggestedStartersOf(ids: string[]): Starter[] {
  return ids.flatMap((id) => STARTERS.find((starter) => starter.id === id) ?? []);
}

/** What goes on after an automation, or undefined while it loads. */
function useFollowOns(automationId: Id<"automations">): FollowOns | undefined {
  return useQuery(api.automations.automationFollowOns.followOns, { automationId });
}

/**
 * Makes a follow-on wired to start after `automationId`, and opens it so it can be looked
 * over and switched on. With `open` false it stays where it is, for a page that shows the
 * new one by itself.
 */
export function useSetUp({ open = true }: { open?: boolean } = {}) {
  const setUp = useMutation(api.automations.automations.setUpFollowOn);
  const router = useRouter();
  const [pending, setPending] = useState<string | null>(null);
  async function onSetUp(
    automationId: Id<"automations">,
    automationName: string,
    starter: Starter,
  ) {
    setPending(`${automationId}:${starter.id}`);
    try {
      const made = await setUp({ automationId, starterId: starter.id });
      if (made.on) {
        toast.success(
          `${starter.name} is built and on. It starts by itself each time ${automationName} finishes.`,
        );
      } else {
        toast.info(`${starter.name} is built but off for now. ${made.problem ?? ""}`.trim());
      }
      if (open) {
        router.push(`/automations/${made.automationId}`, { transitionTypes: ["nav-forward"] });
      } else {
        setPending(null);
      }
    } catch (caught) {
      toast.error(errorMessage(caught, "It could not be set up. Try again."));
      setPending(null);
    }
  }
  return { pending, onSetUp };
}

function Suggestion({
  starter,
  after,
  disabled,
  pending,
  onSetUp,
}: {
  starter: Starter;
  /** The automation it would follow, when that is not plain from where it is shown. */
  after?: string;
  disabled: boolean;
  pending: boolean;
  onSetUp: () => void;
}) {
  return (
    <li className="grid gap-2" data-follow-on={starter.id}>
      <FlowStrip
        size="sm"
        trigger={starter.trigger}
        nodes={starter.nodes}
        edges={starter.edges}
        className="justify-start"
      />
      <span className="grid gap-0.5">
        <span className="text-sm font-medium">{starter.name}</span>
        {after && <span className="text-muted-foreground text-xs">After {after}</span>}
        <span className="text-muted-foreground text-sm">{starter.description}</span>
      </span>
      <Button
        variant="outline"
        size="sm"
        className="justify-self-start"
        disabled={disabled}
        aria-label={`Build ${starter.name}`}
        onClick={onSetUp}
      >
        <Plus />
        {pending ? "Building it" : "Build it"}
      </Button>
    </li>
  );
}

/**
 * Under a finished run: the ready-made automations that would carry on from it, set up in
 * one click. Shows nothing when there are none.
 */
export function FollowOnsAfterRun({
  automationId,
  automationName,
  className,
}: {
  automationId: Id<"automations">;
  automationName: string;
  className?: string;
}) {
  const followOns = useFollowOns(automationId);
  const { pending, onSetUp } = useSetUp();
  const suggested = suggestedStartersOf(followOns?.suggestions ?? []);
  if (suggested.length === 0) return null;
  return (
    <section className={cn("reveal grid gap-3", className)} aria-labelledby="run-follow-ons">
      <div className="grid gap-0.5">
        <h2 id="run-follow-ons" className="text-sm font-semibold">
          Goes well after this
        </h2>
        <p className="text-muted-foreground text-sm">
          Build one and it starts by itself each time {automationName} finishes.
        </p>
      </div>
      <ul className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
        {suggested.map((starter) => (
          <Suggestion
            key={starter.id}
            starter={starter}
            disabled={pending !== null}
            pending={pending === `${automationId}:${starter.id}`}
            onSetUp={() => void onSetUp(automationId, automationName, starter)}
          />
        ))}
      </ul>
    </section>
  );
}

/**
 * On Home: a few follow-ons that would carry on from the team's automations that are on,
 * each built in one click. Shows nothing when there are none.
 */
export function TeamFollowOns({ organizationId }: { organizationId: string }) {
  const picks = useQuery(api.automations.automationFollowOns.teamFollowOns, { organizationId });
  const { pending, onSetUp } = useSetUp();
  const shown = (picks ?? []).flatMap((pick) => {
    const starter = STARTERS.find((each) => each.id === pick.starterId);
    return starter ? [{ ...pick, starter }] : [];
  });
  if (shown.length === 0) return null;
  return (
    <section className="grid content-start gap-3" aria-labelledby="team-goes-well">
      <div className="grid gap-0.5">
        <h2 id="team-goes-well" className="text-sm font-medium">
          Goes well with what you have
        </h2>
        <p className="text-muted-foreground text-sm text-pretty">
          Each one starts by itself when the automation it follows finishes.
        </p>
      </div>
      <ul className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
        {shown.map((pick) => (
          <Suggestion
            key={`${pick.automationId}:${pick.starterId}`}
            starter={pick.starter}
            after={pick.automationName}
            disabled={pending !== null}
            pending={pending === `${pick.automationId}:${pick.starterId}`}
            onSetUp={() => void onSetUp(pick.automationId, pick.automationName, pick.starter)}
          />
        ))}
      </ul>
    </section>
  );
}
