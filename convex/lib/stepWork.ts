// The background work a step starts and waits on: asking the agent (Best Moments, the
// Agent step, choosing B-roll), reading a transcript in (translations, the disclosure
// check). Each runs on stepPool, whose onComplete (stuck.workEnded) hears every ending,
// even a crash or a timeout, so a step whose work broke is ended at once instead of
// waiting for the stuck-step sweep.
import { internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { stepPool } from "./pools";

/** The step actions that report back on their own when they finish. */
export type StepWork = "pick" | "agent" | "match" | "choose" | "translate" | "hear";

const ACTIONS = {
  pick: internal.moments.pick,
  agent: internal.agentStep.run,
  match: internal.broll.match,
  choose: internal.broll.choose,
  translate: internal.captionTranslation.translate,
  hear: internal.disclosure.hear,
} as const;

/** What a step looked like when its work started, to tell later whether it moved on. */
export type StepMark = { stage?: string; retries: number; jobs: number };

/** Starts a step's background work on stepPool, noting the step as it stands now. */
export async function startStepWork(
  ctx: MutationCtx,
  runStepId: Id<"runSteps">,
  work: StepWork,
  options: { live?: boolean } = {},
): Promise<void> {
  const step = await ctx.db.get(runStepId);
  if (!step) return;
  const mark: StepMark = {
    ...(step.stage !== undefined ? { stage: step.stage } : {}),
    retries: step.retries ?? 0,
    jobs: step.jobIds.length,
  };
  const args =
    work === "pick" && options.live !== undefined
      ? { runStepId, live: options.live }
      : { runStepId };
  await stepPool.enqueueAction(ctx, ACTIONS[work], args, {
    onComplete: internal.stuck.workEnded,
    context: { runStepId, work, mark },
  });
}

/**
 * Whether a step is still where its work left it: running, in the same stage, on the
 * same try, with no new jobs and no try booked. Only then did the work end without
 * reporting back.
 */
export function stillWaitingOnWork(
  step: {
    status: string;
    stage?: string;
    retries?: number;
    retryAt?: number;
    jobIds: unknown[];
  },
  mark: StepMark,
): boolean {
  return (
    step.status === "running" &&
    step.retryAt === undefined &&
    step.stage === mark.stage &&
    (step.retries ?? 0) === mark.retries &&
    step.jobIds.length === mark.jobs
  );
}
