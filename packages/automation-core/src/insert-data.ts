/**
 * "Insert data": what a step's prompt can read, as rows a person clicks to put a
 * placeholder in, each with its value from the automation's last run when there is one.
 * The placeholders are the ones templates.ts fills at run time.
 */
import { agentAnswerReads, agentStepSettings } from "./agent-step";
import type { AutomationNode } from "./graph";
import { nodeTypeOf } from "./registry";

/** A run's values, each by the placeholder path that reads it, written short. */
export interface LastRunData {
  /** Read as trigger.<path>. */
  trigger: Record<string, string>;
  /** Read as run.*, client.* and project.*. */
  run: Record<string, string>;
  /** Read as steps.<node id>.<path>; an Agent step's answer as answer.<path>. */
  steps: Record<string, Record<string, string>>;
}

export interface InsertRow {
  label: string;
  /** The placeholder's path, put in as {{path}}. */
  read: string;
  /** Its value in the last run, or null when there is none to show. */
  value: string | null;
}

export interface InsertGroup {
  title: string;
  rows: InsertRow[];
}

const MAX_VALUE = 160;
const MAX_DEPTH = 3;

/** A value written short enough to show on one line. */
export function shortValue(value: unknown): string {
  if (Array.isArray(value)) return `${value.length} item${value.length === 1 ? "" : "s"}`;
  const text = typeof value === "string" ? value : JSON.stringify(value);
  return text.length > MAX_VALUE ? `${text.slice(0, MAX_VALUE - 1)}…` : text;
}

/**
 * Every value inside `value` a placeholder can read, by its path under `prefix`. A list
 * is one value; an object is opened up a few levels deep.
 */
export function flattenForInsert(
  value: unknown,
  prefix: string,
  out: Record<string, string> = {},
  depth = 0,
): Record<string, string> {
  if (value === undefined || value === null) return out;
  if (typeof value === "object" && !Array.isArray(value) && depth < MAX_DEPTH) {
    for (const [key, inner] of Object.entries(value as Record<string, unknown>)) {
      flattenForInsert(inner, prefix ? `${prefix}.${key}` : key, out, depth + 1);
    }
    return out;
  }
  if (prefix) out[prefix] = shortValue(value);
  return out;
}

const NAMED: Record<string, string> = {
  file_url: "File Address",
  file_name: "File Name",
  transcript: "What Is Said in It",
  url: "First File",
  urls: "Every File",
  "run.automation": "Automation",
  "run.started_at": "Started",
  "client.name": "Who It Is For",
  "project.name": "Project",
  "project.slot": "Project Slot",
};

const SMALL = new Set([
  "a",
  "an",
  "and",
  "as",
  "at",
  "by",
  "for",
  "in",
  "of",
  "on",
  "or",
  "the",
  "to",
]);

/** Words in Title Case, short words lowercase except the first. */
export function titleCase(words: string): string {
  return words
    .split(/\s+/)
    .map((word, index) =>
      index > 0 && SMALL.has(word.toLowerCase())
        ? word.toLowerCase()
        : word[0].toUpperCase() + word.slice(1),
    )
    .join(" ");
}

/** A placeholder path in plain words: "result.best_title" reads "Best Title". */
export function readLabel(path: string): string {
  if (NAMED[path]) return NAMED[path];
  const last = path.replace(/^(result|answer|body)\./, "");
  const words = last.replace(/[._]/g, " ").trim();
  return words ? titleCase(words) : "Result";
}

function row(read: string, value: string | undefined, label = readLabel(read)): InsertRow {
  return { label, read, value: value ?? null };
}

/**
 * The rows to pick from for a step: the file that started the run, each step before it,
 * and the run itself. `before` is nearest first.
 */
export function insertGroups(options: {
  /** Each with the name it shows on the canvas. */
  before: (Pick<AutomationNode, "id" | "kind" | "stepId" | "input"> & { title: string })[];
  startGivesFile: boolean;
  last: LastRunData | null;
}): InsertGroup[] {
  const { before, startGivesFile, last } = options;
  const groups: InsertGroup[] = [];

  const start: InsertRow[] = [];
  const trigger = last?.trigger ?? {};
  if (startGivesFile || trigger.file_url) {
    start.push(row("trigger.file_url", trigger.file_url, NAMED.file_url));
    start.push(row("trigger.transcript", trigger.transcript, NAMED.transcript));
  }
  for (const [path, value] of Object.entries(trigger)) {
    if (path === "file_url" || path === "transcript") continue;
    start.push(row(`trigger.${path}`, value, readLabel(path)));
  }
  if (start.length) groups.push({ title: "The File That Started the Run", rows: start });

  for (const node of before) {
    const made = last?.steps[node.id] ?? {};
    const rows: InsertRow[] = [];
    const gives = nodeTypeOf(node)?.gives;
    if (gives === "file" || gives === "files" || made.urls) {
      rows.push(row(`steps.${node.id}.urls`, made.urls, NAMED.urls));
    }
    const reads = new Set<string>();
    // An Agent step's answer is read as answer.*: the answer about the file a step works
    // on when it ran once per file, and its one answer otherwise.
    const own = node.kind === "agent" ? "answer" : "result";
    if (node.kind === "agent") {
      for (const { read } of agentAnswerReads(agentStepSettings(node.input))) {
        if (read) reads.add(`answer.${read}`);
      }
    }
    for (const path of Object.keys(made)) if (path.startsWith(own)) reads.add(path);
    for (const path of reads)
      rows.push(row(`steps.${node.id}.${path}`, made[path], readLabel(path)));
    if (rows.length) groups.push({ title: node.title, rows });
  }

  const run = last?.run ?? {};
  groups.push({
    title: "This Run",
    rows: ["client.name", "run.automation", "run.started_at", "project.name", "project.slot"]
      .filter((path) => !path.startsWith("project.") || run[path] || path === "project.name")
      .map((path) => row(path, run[path])),
  });
  return groups;
}

const PLACEHOLDER = /\{\{\s*([^{}]+?)\s*\}\}/g;

/** The value the last run gave a placeholder path, if it had one. */
function lastValue(path: string, last: LastRunData | null): string | undefined {
  if (!last) return undefined;
  if (path.startsWith("trigger.")) return last.trigger[path.slice("trigger.".length)];
  if (path.startsWith("steps.")) {
    const [, id, ...rest] = path.split(".");
    return last.steps[id]?.[rest.join(".")];
  }
  return last.run[path];
}

/**
 * A prompt as a person reads it: each placeholder shown as its value from the last run,
 * or as its name in brackets when there is no value to show.
 */
export function promptPreview(prompt: string, last: LastRunData | null): string {
  return prompt.replace(PLACEHOLDER, (_, path: string) => {
    const own = path.startsWith("steps.")
      ? path.split(".").slice(2).join(".")
      : path.replace(/^trigger\./, "");
    return lastValue(path, last) ?? `[${readLabel(own)}]`;
  });
}
