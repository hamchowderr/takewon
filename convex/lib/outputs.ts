import {
  fileNameOfLink,
  plainName,
  runOutputNames,
  runPlatforms,
  runStem,
} from "@takewon/automation-core";
import { CAROUSEL_STEP, getStep } from "@takewon/step-catalog";

/** Collects every http(s) URL inside a toolkit result, whatever its shape. */
export function collectUrls(value: unknown, found: string[] = [], depth = 0): string[] {
  if (depth > 6 || found.length >= 100) return found;
  if (typeof value === "string") {
    if (/^https?:\/\/\S+$/.test(value) && !found.includes(value)) found.push(value);
  } else if (Array.isArray(value)) {
    for (const item of value) collectUrls(item, found, depth + 1);
  } else if (value && typeof value === "object") {
    for (const item of Object.values(value)) collectUrls(item, found, depth + 1);
  }
  return found;
}

/**
 * Readable names for a run's files, by link: "Space interviews clip 1" rather than the
 * job id the toolkit named the file after. Steps are named in the canvas's order.
 */
type RunStepFiles = {
  nodeId: string;
  outputs: string[];
  labels?: { url: string; label: string }[];
  items?: { url: string; from: string | null; kind?: string }[];
};

/** The platform each of a run's videos was made for, by link, such as "TikTok". */
export function outputPlatformsOf(
  run: { nodes: unknown[] },
  steps: RunStepFiles[],
): Record<string, string> {
  return runPlatforms(
    run.nodes as { id: string; kind: string; off?: boolean; input?: Record<string, unknown> }[],
    steps,
  );
}

export function outputNamesOf(
  run: { trigger: unknown; automationName: string; nodes: unknown[] },
  steps: RunStepFiles[],
): Record<string, string> {
  const byNode = new Map(steps.map((step) => [step.nodeId, step]));
  const ordered = (
    run.nodes as { id: string; kind?: string; stepId?: string; input?: Record<string, unknown> }[]
  ).flatMap((node) => {
    const step = byNode.get(node.id);
    // Carousel From A Video draws with the Make A Carousel step, so its files are named alike.
    const stepId = node.kind === "carousel" ? CAROUSEL_STEP : (node.stepId ?? null);
    if (!step) return [];
    // Where each file came from, so parallel branches name their files after their own.
    const from = step.items
      ? Object.fromEntries(step.items.map((item) => [item.url, item.from]))
      : undefined;
    return [{ stepId, outputs: step.outputs, labels: step.labels, input: node.input, from }];
  });
  return runOutputNames(
    runStem(startingFileName(run.trigger), run.automationName),
    ordered,
    outputPlatformsOf(run, steps),
  );
}

/** The name of the file that started a run: as uploaded, or else from its address. */
export function startingFileName(trigger: unknown): string | null {
  const { file_name: name, file_url: url } = (trigger ?? {}) as Record<string, unknown>;
  if (typeof name === "string" && name) return name;
  if (typeof url !== "string") return null;
  try {
    const last = new URL(url).pathname.split("/").filter(Boolean).pop();
    return last ? decodeURIComponent(last) : null;
  } catch {
    return null;
  }
}

/**
 * Readable names for the files of a step run by hand on the Steps page, by link: after the
 * file it was given ("Space interviews clip 1"), else after the step itself.
 */
export function handOutputNames(job: {
  stepId: string;
  input: unknown;
  outputs: string[];
}): Record<string, string> {
  const given = collectUrls(job.input)[0];
  const title = getStep(job.stepId)?.title ?? "Step";
  const stem = plainName(given ? fileNameOfLink(given) : null) ?? title;
  return runOutputNames(stem, [{ stepId: job.stepId, outputs: job.outputs }]);
}
