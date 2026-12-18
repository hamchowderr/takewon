// What a step's jobs are given besides its files: its settings, values earlier steps
// made, partner files at a pairing step, and what placeholders can read.
import {
  type AutomationEdge,
  type AutomationNode,
  chooseFiles,
  fileFields,
  joinOf,
  nodeTypeOf,
  partnersOf,
  readSource,
  settingsForLaterSteps,
  type TemplateContext,
  upstreamOf,
  valueFrom,
  wantedKind,
  withBrand,
  withStart,
} from "@takewon/automation-core";
import { getStep } from "@takewon/step-catalog";
import type { Doc } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { type Item } from "./items";
import { brandOfRun } from "./queue";
import { outputsToward } from "./stepFiles";

/**
 * A named value an earlier step made, by the file each of its jobs worked on: for a
 * transcript step, each file's captions.
 */
export async function valuesByFile(
  ctx: MutationCtx,
  step: Doc<"runSteps"> | undefined,
  source: { value: string; from: AutomationNode },
): Promise<Map<string, unknown>> {
  const found = new Map<string, unknown>();
  const field = getStep(source.from.stepId ?? "")?.primaryInput;
  if (!step || step.status !== "done" || !field) return found;
  for (const jobId of step.jobIds) {
    const job = await ctx.db.get(jobId);
    if (job?.status !== "done") continue;
    const file = (job.input as Record<string, unknown>)[field];
    const value = valueFrom(source.from.stepId ?? "", source.value, job.result);
    if (typeof file === "string" && value !== undefined) found.set(file, value);
  }
  return found;
}

/**
 * Each job's partner files from the other lines meeting at a pairing step, or a plain
 * reason a job has none. A file field already given a fixed address keeps it.
 */
export function pairPartners(
  node: AutomationNode,
  run: Doc<"runs">,
  byNode: Map<string, Doc<"runSteps">>,
  nodeType: NonNullable<ReturnType<typeof nodeTypeOf>>,
  primary: string,
  planned: Record<string, unknown>[],
): Record<string, unknown>[] | string {
  const mode = joinOf(node) as "source" | "position";
  const [first, ...others] = upstreamOf(node.id, run.edges as AutomationEdge[]);
  if (!first || others.length === 0) return planned;
  const known = new Map<string, Item>();
  for (const other of byNode.values()) {
    for (const item of (other.items ?? []) as Item[]) known.set(item.url, item);
  }
  const traced = (url: string) => ({ url, source: known.get(url)?.source ?? url });
  const nameOf = (url: string) => decodeURIComponent(url.split(/[?#]/)[0].split("/").pop() ?? url);
  const main = planned.map((input) => traced(String(input[primary] ?? "")));

  let result = planned;
  for (const field of fileFields(nodeType)) {
    // Only fields that take a kind of media, so an address to call back is never paired.
    if (field === primary || wantedKind(field) === "any") continue;
    const set = readSource(node.input[field]);
    const from =
      set.from === "auto"
        ? others
        : set.from === "step" && others.includes(set.id)
          ? [set.id]
          : null;
    if (!from) continue;
    const pool = chooseFiles(wantedKind(field), [
      from.flatMap((id) => outputsToward(byNode.get(id), node, run)),
    ]);
    if (pool.length === 0) continue;
    const partners = partnersOf(mode, main, pool.map(traced));
    const missing = partners.findIndex((partner) => partner === null);
    if (missing >= 0) {
      const file = nameOf(main[missing].url);
      return mode === "source"
        ? `Nothing from the other line started from the same upload as ${file}, so it has nothing to be paired with.`
        : `The other line handed on fewer files than the first, so ${file} has nothing to be paired with.`;
    }
    result = result.map((input, index) => ({ ...input, [field]: partners[index] }));
  }
  return result;
}

/**
 * What placeholders can read of every finished step: its files and, for a step that ran
 * as a single job, that job's result. An Agent step's result is its answer; its `answer`
 * is the one for the file a job works on (see answersByFile).
 */
export async function templateSteps(
  ctx: QueryCtx,
  run: Doc<"runs">,
  node: AutomationNode,
  byNode: Map<string, Doc<"runSteps">>,
): Promise<TemplateContext["steps"]> {
  const steps: TemplateContext["steps"] = {};
  let all: Doc<"runSteps">[] | null = null;
  for (const [nodeId, other] of byNode) {
    if (other.status !== "done") continue;
    const only =
      other.answer === undefined && other.jobIds.length === 1
        ? await ctx.db.get(other.jobIds[0])
        : null;
    const urls = outputsToward(other, node, run);
    steps[nodeId] = { url: urls[0], urls, result: other.answer ?? only?.result };
    const kind = (run.nodes as AutomationNode[]).find((one) => one.id === nodeId)?.kind;
    if (kind !== "agent" || other.answer === undefined) continue;
    all ??= await ctx.db
      .query("runSteps")
      .withIndex("by_run", (q) => q.eq("runId", run._id))
      .take(400);
    const files = all.filter((one) => one.parentStepId === other._id);
    if (files.length) steps[nodeId].answers = answersByFile(files, byNode);
    else steps[nodeId].answer = other.answer;
  }
  return steps;
}

/**
 * An Agent step's answer about each file, by the address of every file it reaches: the
 * file the agent was asked about, and each file made from it later on (traced to the
 * same upload). A file traced to two answered files gets neither.
 */
function answersByFile(
  files: Doc<"runSteps">[],
  byNode: Map<string, Doc<"runSteps">>,
): Record<string, unknown> {
  const known = new Map<string, Item>();
  for (const other of byNode.values()) {
    for (const item of (other.items ?? []) as Item[]) known.set(item.url, item);
  }
  const sourceOf = (url: string) => known.get(url)?.source ?? url;
  const answers: Record<string, unknown> = {};
  const bySource = new Map<string, unknown>();
  const shared = new Set<string>();
  for (const file of files) {
    if (file.status !== "done" || !file.agentFile) continue;
    answers[file.agentFile] = file.answer;
    const source = sourceOf(file.agentFile);
    if (bySource.has(source)) shared.add(source);
    bySource.set(source, file.answer);
  }
  for (const url of known.keys()) {
    const source = sourceOf(url);
    if (Object.hasOwn(answers, url) || shared.has(source) || !bySource.has(source)) continue;
    answers[url] = bySource.get(source);
  }
  return answers;
}

/**
 * A step's settings as its jobs get them: the team's logo, colour, font and music fill
 * whatever the step leaves empty, the name of the file that started the run fills a title
 * left empty, and anything it must switch on for a later step that is waiting is on.
 */
export async function stepSettings(
  ctx: MutationCtx,
  run: Doc<"runs">,
  node: AutomationNode,
): Promise<Record<string, unknown>> {
  const nodeType = nodeTypeOf(node);
  return {
    ...(nodeType
      ? withStart(
          nodeType,
          withBrand(nodeType, node.input, await brandOfRun(ctx, run)),
          (run.trigger ?? {}) as Record<string, unknown>,
        )
      : node.input),
    ...settingsForLaterSteps(node, run.nodes as AutomationNode[], run.edges as AutomationEdge[]),
  };
}
