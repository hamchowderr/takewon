// The Send to a URL step (automation-core send.ts): posts the files that reach it, with
// the run's details, to an address, then hands the same files on. The post is made by
// convex/team/send.ts through the outbound pool (lib/pools.ts), which tries again when the
// address does not answer.
import { type AutomationNode, sendProblem } from "@takewon/automation-core";
import { internal } from "../_generated/api";
import type { Doc } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { outboundPool } from "./pools";
import { failStep } from "./stepFail";
import { incomingFiles } from "./stepFiles";

type StepsByNode = Map<string, Doc<"runSteps">>;

/** Starts a "send" step: notes what it sends and asks for the post to be made. */
export async function startSend(
  ctx: MutationCtx,
  run: Doc<"runs">,
  node: AutomationNode,
  step: Doc<"runSteps">,
  byNode: StepsByNode,
) {
  const problem = sendProblem(node.input);
  if (problem) {
    await failStep(ctx, run, step, byNode, problem);
    return;
  }
  await ctx.db.patch(step._id, {
    status: "running",
    stage: "send",
    startedAt: Date.now(),
    outputs: incomingFiles(node, run, byNode),
  });
  await outboundPool.enqueueAction(
    ctx,
    internal.team.send.post,
    { runStepId: step._id },
    { onComplete: internal.team.send.done, context: { runStepId: step._id } },
  );
}
