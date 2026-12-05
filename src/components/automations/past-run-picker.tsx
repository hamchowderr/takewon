"use client";

import type { Id } from "@convex/_generated/dataModel";
import { History } from "lucide-react";
import { useState } from "react";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

const when = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

export type PastRun = {
  runId: Id<"runs">;
  startedAt: number;
  startedWith: string | null;
  /** For a test of one step: that step's name. */
  testOf?: string | null;
};

/**
 * Picks one of the automation's past runs that got as far as a step, to test the step with
 * what that run made before it.
 */
export function PastRunPicker({
  open,
  onOpenChange,
  runs,
  start,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  runs: PastRun[];
  start: (runId: Id<"runs">) => Promise<void>;
}) {
  const [starting, setStarting] = useState<Id<"runs"> | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Test this step with a past run</DialogTitle>
          <DialogDescription>
            This step reads what that run, or a test of an earlier step, made before it. Nothing before it runs again, and
            nothing after it runs.
          </DialogDescription>
        </DialogHeader>
        <ul aria-label="Past runs" className="-mx-2 flex flex-col">
          {runs.map((run) => (
            <li key={run.runId}>
              <button
                type="button"
                disabled={starting !== null}
                onClick={async () => {
                  setStarting(run.runId);
                  setProblem(null);
                  try {
                    await start(run.runId);
                  } catch (error) {
                    setProblem(
                      (error as { data?: { message?: string } }).data?.message ??
                        "That run could not be used. Try another.",
                    );
                  } finally {
                    setStarting(null);
                  }
                }}
                className="hover:bg-muted focus-visible:bg-muted flex w-full items-center gap-3 rounded-md px-2 py-2 text-left outline-none disabled:opacity-60"
              >
                <History className="text-muted-foreground size-4 shrink-0" aria-hidden="true" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm">
                    {run.testOf ? `Test of ${run.testOf}` : (run.startedWith ?? "With no file")}
                  </span>
                  <span className="text-muted-foreground block truncate text-xs">
                    {when.format(run.startedAt)}
                    {run.testOf && run.startedWith ? `, on ${run.startedWith}` : ""}
                  </span>
                </span>
                {starting === run.runId && (
                  <span className="text-muted-foreground text-xs">Starting</span>
                )}
              </button>
            </li>
          ))}
        </ul>
        {problem && (
          <p role="alert" className="text-destructive text-sm">
            {problem}
          </p>
        )}
      </DialogContent>
    </Dialog>
  );
}
