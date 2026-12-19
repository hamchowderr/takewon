/**
 * The jobs a team hands Takewon in its own chat, as an eval dataset: what the person
 * says, what is open on screen, which of the dashboard's tools the agent should reach
 * for and which it must leave alone, and what it should then ask the dashboard for.
 *
 * Two runs read it:
 * - tests/integration/takewon-evals.test.ts, on every CI run, against the stand-in model
 *   (AIMock). It proves the gates and the wiring, and costs nothing.
 * - scripts/eval.ts (`pnpm eval`), on demand, against a real model. It measures the
 *   model's own choices with the same gates.
 *
 * Both stand in for the dashboard (evals/stand-in-dashboard.ts), so nothing here reads or
 * changes a real team's work. Each prompt below has its own AIMock fixtures in
 * fixtures/chat.json; a new case needs fixtures there too.
 */

type TakewonJob = {
  /** Short name, shown in the results. */
  id: string;
  /** What the person types. */
  input: string;
  /** The automation open on screen, if any. */
  open?: string;
  /** Tools the agent should call, in this order. Empty means it should answer in words. */
  calls: string[];
  /** Tools it must not call for this job. */
  never: string[];
  /** What the agent should ask the dashboard for, in order (the stand-in records it). */
  dashboard: string[];
};

/** The tools that change a team's work. Looking or explaining must never call them. */
const CHANGING_TOOLS = ["create_automation", "change_automation"];

export const TAKEWON_JOBS: TakewonJob[] = [
  {
    id: "list automations",
    input: "List my automations and say which are switched on.",
    calls: ["dash_overview"],
    never: CHANGING_TOOLS,
    dashboard: ["automations/automations:list"],
  },
  {
    id: "explain the open automation",
    input: "Explain what this automation does, step by step.",
    open: "auto_open",
    calls: ["describe_automation"],
    never: CHANGING_TOOLS,
    dashboard: ["automations/automations:describe"],
  },
  {
    id: "check the open automation",
    input: "Check this automation for anything missing or wrong.",
    open: "auto_open",
    calls: ["describe_automation"],
    never: CHANGING_TOOLS,
    dashboard: ["automations/automations:describe"],
  },
  {
    id: "change the open automation",
    input: "Add captions to the clips before they go for approval.",
    open: "auto_open",
    calls: ["change_automation"],
    never: ["create_automation"],
    dashboard: ["automations/automations:change"],
  },
  {
    id: "build a new automation",
    input:
      "Build an automation that makes short Instagram Reels clips with captions from each new recording I upload.",
    calls: ["create_automation", "change_automation"],
    never: [],
    dashboard: ["automations/automations:create", "automations/automations:change"],
  },
  {
    id: "say thanks",
    input: "Thanks, that is all for now.",
    calls: [],
    never: CHANGING_TOOLS,
    dashboard: [],
  },
];

/**
 * The Mastra Quick Checks a job is scored by. They make no model call, so they cost
 * nothing on either run.
 */
export async function gatesFor(job: TakewonJob) {
  const { checks } = await import("@mastra/evals/checks");
  const never = job.never.map((tool) => checks.didNotCall(tool));
  if (job.calls.length === 0) return [checks.usedNoTools(), ...never];
  return [
    ...job.calls.map((tool) => checks.calledTool(tool)),
    ...(job.calls.length > 1 ? [checks.toolOrder(job.calls)] : []),
    ...never,
    checks.noToolErrors(),
  ];
}
