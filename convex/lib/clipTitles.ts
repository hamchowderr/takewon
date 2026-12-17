import type { StepDefinition } from "@takewon/step-catalog";
import type { Doc } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import { type Item } from "./items";

type Planned = Record<string, unknown>;

const isEmpty = (value: unknown) => value === undefined || value === null || value === "";

/**
 * The title Best Moments gave each clip it cut, by the address of every file that clip
 * became later in the run (followed, captioned, levelled). A Best Moments step keeps its
 * moments in the order of its cut jobs, so each job's file is that moment's clip.
 */
export async function clipTitlesByFile(
  ctx: QueryCtx,
  byNode: Map<string, Doc<"runSteps">>,
): Promise<Map<string, string>> {
  const cut = new Map<string, string>();
  for (const step of byNode.values()) {
    if (!step.moments?.length) continue;
    for (const [index, jobId] of step.jobIds.entries()) {
      const title = step.moments[index]?.title;
      if (!title) continue;
      const job = await ctx.db.get(jobId);
      for (const url of job?.outputs ?? []) if (!cut.has(url)) cut.set(url, title);
    }
  }
  if (cut.size === 0) return cut;

  // Where each file came from, from the steps' items.
  const from = new Map<string, string>();
  for (const step of byNode.values()) {
    for (const item of (step.items ?? []) as Item[]) {
      if (item.from && !from.has(item.url)) from.set(item.url, item.from);
    }
  }
  const titleOf = (url: string): string | undefined => {
    let at: string | undefined = url;
    for (let hops = 0; at && hops < 50; hops++) {
      const found = cut.get(at);
      if (found) return found;
      at = from.get(at);
    }
    return undefined;
  };
  const found = new Map(cut);
  for (const url of from.keys()) {
    const title = titleOf(url);
    if (title) found.set(url, title);
  }
  return found;
}

/**
 * Each job's settings with those the step fills from its clip (`clipInputs`) filled in,
 * when the step left them empty and the job's file was cut as a clip with a title.
 */
export async function withClipInputs(
  ctx: QueryCtx,
  definition: Pick<StepDefinition, "clipInputs">,
  nodeInput: Record<string, unknown>,
  byNode: Map<string, Doc<"runSteps">>,
  primary: string,
  planned: Planned[],
): Promise<Planned[]> {
  const fields = Object.keys(definition.clipInputs ?? {}).filter((field) =>
    isEmpty(nodeInput[field]),
  );
  if (fields.length === 0) return planned;
  const titles = await clipTitlesByFile(ctx, byNode);
  if (titles.size === 0) return planned;
  return planned.map((input) => {
    const title = titles.get(String(input[primary] ?? ""));
    if (!title) return input;
    return { ...input, ...Object.fromEntries(fields.map((field) => [field, title])) };
  });
}
