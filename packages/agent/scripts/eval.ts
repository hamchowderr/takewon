/**
 * pnpm eval: Takewon's eval dataset (evals/takewon-jobs.ts) against a REAL model, scored
 * by the same Mastra Quick Checks the CI run uses on the stand-in model.
 *
 * The CI run (tests/integration/takewon-evals.test.ts) proves the wiring; this measures
 * the model's own choices: does it reach for the right tool, in the right order, and
 * leave the tools that change a team's work alone when it is only asked to look. It
 * spends real tokens, so it is not part of every CI run. Run it after a prompt, tool or
 * model change, from the "Agent evals" workflow on GitHub (Actions → Agent evals → Run
 * workflow) or locally with a key in the environment:
 *
 *   ANTHROPIC_API_KEY=... pnpm --filter @takewon/agent eval
 *
 * The dashboard is stood in for (evals/stand-in-dashboard.ts), so no team's work is read
 * or changed. Tools that would ask first in the app run without asking here: the eval
 * scores what the agent chooses to do, and the CI tests prove the asking.
 *
 * Cost controls:
 * - Quick Checks make no model call, and thread titles are off for the run.
 * - One job at a time, output capped per call, and a running token total that stops the
 *   run past EVAL_TOKEN_BUDGET (default 1,000,000).
 *   Every turn sends the agent's whole tool list, about 90,000 tokens of a job, most of
 *   it read from Anthropic's prompt cache after the first job.
 * - NODE_ENV=test turns off observational memory and the agent workspace.
 */
import { randomBytes, randomUUID } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

// Environment BEFORE any app module loads: src/lib/env.ts checks it on import.
const scratch = mkdtempSync(path.join(tmpdir(), "takewon-eval-"));
process.env.NODE_ENV = "test";
process.env.USE_AIMOCK = "false";
process.env.CHAT_MODEL ||= "anthropic/claude-sonnet-5-5";
process.env.TURSO_DATABASE_URL = `file:${path.join(scratch, "eval.db").replace(/\\/g, "/")}`;
process.env.APP_SECRET ??= randomBytes(32).toString("hex");

const model = process.env.CHAT_MODEL;
if (model.startsWith("anthropic/") && !process.env.ANTHROPIC_API_KEY?.startsWith("sk-ant-")) {
  console.error(
    "ANTHROPIC_API_KEY is missing or is not an Anthropic key. Set it, or set CHAT_MODEL to another provider and its key.",
  );
  process.exit(1);
}

const BUDGET = Number(process.env.EVAL_TOKEN_BUDGET ?? 1_000_000);
if (!Number.isFinite(BUDGET) || BUDGET <= 0) {
  // A NaN budget would make the over-budget check never fire.
  console.error(
    `EVAL_TOKEN_BUDGET must be a positive number of tokens, got "${process.env.EVAL_TOKEN_BUDGET}".`,
  );
  process.exit(1);
}
const MAX_OUTPUT_TOKENS = 2048;
const USER = "u-eval";

const { runEvals } = await import("@mastra/core/evals");
const { Mastra } = await import("@mastra/core/mastra");
const { InMemoryStore } = await import("@mastra/core/storage");
const { standInDashboard } = await import("../evals/stand-in-dashboard");
const { gatesFor, TAKEWON_JOBS } = await import("../evals/takewon-jobs");
const { useDashClientForTests } = await import("../src/mastra/takewon/convex");
const { rememberSession } = await import("../src/mastra/takewon/session-store");

const dashboard = standInDashboard();
useDashClientForTests(() => dashboard.client);
const { chatAgent } = await import("../src/mastra/agents/chat");
const mastra = new Mastra({ agents: { chat: chatAgent }, storage: new InMemoryStore() });
const agent = mastra.getAgent("chat");

/** The provider's own message (billing, auth, rate limit), without the stack dump. */
function rootMessage(err: unknown): string {
  let cur = err as { message?: string; cause?: unknown } | undefined;
  let msg = String(cur?.message ?? err);
  while (cur?.cause) {
    cur = cur.cause as typeof cur;
    msg = String(cur?.message ?? msg);
  }
  return msg;
}

// EVAL_ONLY="build" runs only the jobs whose name contains it.
const only = process.env.EVAL_ONLY;
const jobs = only ? TAKEWON_JOBS.filter((job) => job.id.includes(only)) : TAKEWON_JOBS;

let spent = 0;
let failed = 0;
console.log(`Model ${model} · ${jobs.length} jobs · token budget ${BUDGET}\n`);

for (const job of jobs) {
  dashboard.reset();
  rememberSession(USER, {
    convexToken: "eval",
    organizationId: "team_1",
    automationId: job.open ?? null,
  });
  const result = await runEvals({
    data: [{ input: job.input }],
    target: agent,
    // A fresh thread per job, so no job sees another's answer.
    targetOptions: {
      memory: { resource: USER, thread: randomUUID(), options: { generateTitle: false } },
      modelSettings: { maxOutputTokens: MAX_OUTPUT_TOKENS },
    },
    gates: await gatesFor(job),
    concurrency: 1,
    onItemComplete: ({ targetResult }) => {
      spent += targetResult.usage?.totalTokens ?? 0;
      if (process.env.EVAL_VERBOSE) {
        console.log(JSON.stringify(targetResult, null, 1).slice(0, 20000));
      }
    },
  }).catch((err: unknown) => {
    // The model call itself failed, so no later job would fare better.
    console.error(`\nStopped on "${job.id}": ${rootMessage(err)}`);
    process.exit(3);
  });

  // A real model may look around first (list, then read); what counts is that it asked
  // for each expected thing in order, and changed nothing the job did not ask for.
  const asked = dashboard.calls.map((call) => call.name);
  let next = 0;
  for (const name of asked) if (name === job.dashboard[next]) next++;
  const changedMore = dashboard.calls.some(
    (call) => call.kind === "mutation" && !job.dashboard.includes(call.name),
  );
  const dashboardOk = next === job.dashboard.length && !changedMore;
  const ok = result.verdict === "passed" && dashboardOk;
  if (!ok) failed++;
  const detail = [
    ...(result.gateResults ?? []).filter((g) => !g.passed).map((g) => g.id),
    ...(dashboardOk ? [] : [`asked the dashboard for ${asked.join(", ") || "nothing"}`]),
    ...(dashboard.misses.length
      ? [`the stand-in had no answer for ${dashboard.misses.join(", ")}`]
      : []),
  ].join("; ");
  const extra =
    asked.length > job.dashboard.length ? `   [asked the dashboard: ${asked.join(", ")}]` : "";
  console.log(
    `${ok ? "PASS" : "FAIL"}  ${job.id}${detail ? `   (${detail})` : ""}${ok ? extra : ""}`,
  );

  if (spent > BUDGET) {
    console.error(`\nStopped: ${spent} tokens used, over the ${BUDGET} budget.`);
    process.exit(2);
  }
}

console.log(`\n${jobs.length - failed}/${jobs.length} passed · ${spent} tokens used`);
process.exit(failed ? 1 : 0);
