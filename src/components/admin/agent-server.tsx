"use client";

import { api } from "@convex/_generated/api";
import type { FunctionReturnType } from "convex/server";
import { useAction, useQuery } from "convex/react";
import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { errorMessage } from "@/lib/catalog";

import { OperatorOnly } from "./operator-only";

type Health = NonNullable<FunctionReturnType<typeof api.agentHealth.read>>;

/**
 * Platform Admin, Agent Server: whether the agent server at AGENT_URL answers. It is checked
 * every 5 minutes; after 2 failed checks in a row the people who run this copy are emailed,
 * and emailed again once it answers.
 */
export function AgentServer() {
  return (
    <OperatorOnly>
      <div className="flex flex-col gap-8">
        <div className="flex flex-col gap-1">
          <h1 className="text-2xl font-semibold tracking-tight">Agent Server</h1>
          <p className="text-muted-foreground text-sm">
            The agent that every team&apos;s AI steps and chat use. Checked every 5 minutes; you get
            an email after 2 failed checks in a row, and again when it answers.
          </p>
        </div>
        <AgentHealthCard />
      </div>
    </OperatorOnly>
  );
}

const LIGHT: Record<Health["status"], { label: string; dot: string }> = {
  answering: { label: "Answering", dot: "bg-emerald-500" },
  checking_again: { label: "Missed One Check", dot: "bg-amber-500" },
  unreachable: { label: "Can't Be Reached", dot: "bg-destructive" },
  not_set_up: { label: "Not Set Up", dot: "bg-muted-foreground" },
};

const at = (time: number | null) =>
  time
    ? new Date(time).toLocaleString(undefined, {
        weekday: "short",
        month: "short",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit",
      })
    : "Not yet";

/** What the card lists under the status light. */
function agentFacts(health: Health): [string, React.ReactNode][] {
  const facts: [string, React.ReactNode][] = [
    [
      "Address",
      <span key="address" className="font-mono break-all">
        {health.address ?? "AGENT_URL is not set"}
      </span>,
    ],
    ["Last Checked", at(health.checkedAt)],
    ["Last Answered", at(health.lastAnsweredAt)],
  ];
  if (health.downSince !== null) facts.push(["Not Answering Since", at(health.downSince)]);
  if (health.failures > 0) facts.push(["Failed Checks In A Row", String(health.failures)]);
  return facts;
}

/** Check Again: runs the same check the backend runs every 5 minutes, and says how it went. */
function useCheckNow() {
  const checkNow = useAction(api.agentHealth.checkNow);
  const [checking, setChecking] = useState(false);
  async function onCheck() {
    setChecking(true);
    try {
      if (await checkNow({})) toast.success("The agent server answered.");
      else toast.error("The agent server did not answer.");
    } catch (caught) {
      toast.error(errorMessage(caught, "The check could not run. Try again in a moment."));
    } finally {
      setChecking(false);
    }
  }
  return { checking, onCheck };
}

function FactList({ health }: { health: Health }) {
  return (
    <dl className="grid grid-cols-1 gap-x-6 gap-y-3 text-sm sm:grid-cols-2 lg:grid-cols-3">
      {agentFacts(health).map(([label, value]) => (
        <div key={label} className="flex min-w-0 flex-col gap-0.5">
          <dt className="text-muted-foreground text-xs">{label}</dt>
          <dd className="min-w-0">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Why it failed, and that the operator was emailed. */
function Trouble({ health }: { health: Health }) {
  return (
    <>
      {health.reason && (
        <p role="alert" className="text-destructive text-sm">
          {health.reason}
        </p>
      )}
      {health.alerted && (
        <p className="text-muted-foreground text-sm">
          You were emailed. Check AGENT_URL on this backend and that the agent server is running.
        </p>
      )}
    </>
  );
}

function AgentHealthCard() {
  const health = useQuery(api.agentHealth.read, {});
  const { checking, onCheck } = useCheckNow();
  if (health === undefined) return <Skeleton className="h-40 w-full rounded-xl" />;
  const light = health ? LIGHT[health.status] : { label: "Not Checked Yet", dot: "bg-muted" };
  return (
    <section
      aria-label="Agent Server Status"
      className="bg-surface flex flex-col gap-5 rounded-xl p-5"
      data-testid="agent-server"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <span className="flex items-center gap-2 text-sm font-medium">
          <span aria-hidden="true" className={`size-2 rounded-full ${light.dot}`} />
          {light.label}
        </span>
        <Button size="sm" variant="outline" disabled={checking} onClick={() => void onCheck()}>
          {checking ? "Checking" : "Check Again"}
        </Button>
      </div>
      {health ? (
        <>
          <FactList health={health} />
          <Trouble health={health} />
        </>
      ) : (
        <p className="text-muted-foreground text-sm">
          The first check runs within 5 minutes, or now with Check Again.
        </p>
      )}
    </section>
  );
}
