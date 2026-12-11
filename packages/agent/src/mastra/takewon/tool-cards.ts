import type { ToolDisplayEvent, ToolDisplayFn } from "@mastra/core/channels";
import { Actions, Button, Card, CardText } from "chat";

/**
 * The agent's "ask first" cards in the chat apps (Teams, Slack, Discord, Telegram), in
 * plain words. Mastra's own card shows the tool id and its raw settings, such as
 * "change_automation jh75f3…", which means nothing to the person who has to approve it.
 *
 * Only the asking and its answer are shown. Every other tool event stays hidden, as with
 * `toolDisplay: "hidden"`. The button ids are Mastra's own (`tool_approve:` and
 * `tool_deny:` with the tool call id), so its approval handling is unchanged.
 *
 * The words follow the app's chat (src/components/agent/tool-words.ts). That file needs
 * the app's step catalog, which the agent server does not ship, so the tools that ask
 * are worded again here.
 */

type Args = Record<string, unknown> | undefined;
type AskWords = { question: string; lines: string[] };

const isText = (value: unknown): value is string =>
  typeof value === "string" && value.trim().length > 0;

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

function fileName(key: string): string {
  return key.split("/").filter(Boolean).pop() ?? key;
}

function folderText(path: unknown): string {
  return isText(path)
    ? path
        .split("/")
        .map((part) => part.trim())
        .filter(Boolean)
        .join("/")
    : "";
}

type Change = Record<string, unknown>;

/** One line for each kind of change to an automation; null leaves it out. */
const CHANGE_LINES: Record<string, (change: Change) => string | null> = {
  add: (change) => (isText(change.label) ? `Add the step "${change.label}"` : "Add a step"),
  remove: (change) =>
    `Remove ${count(Array.isArray(change.ids) ? change.ids.length : 1, "step", "steps")}`,
  connect: () => "Join two steps",
  disconnect: () => "Take away the line between two steps",
  set: (change) =>
    `Change ${count(Object.keys((change.settings as object | undefined) ?? {}).length, "setting", "settings")} of a step`,
  use: () => "Choose which file a step works on",
  rename: (change) =>
    isText(change.label) ? `Rename a step to "${change.label}"` : "Rename a step",
  meet: () => "Choose how files meet at a step",
  switch: () => "Switch a step on or off",
  duplicate: () => "Copy steps",
  trigger: () => "Change what starts it",
  addTrigger: () => "Add another way to start it",
  removeTrigger: () => "Remove a trigger",
  name: (change) =>
    isText(change.name) ? `Rename the automation to "${change.name}"` : "Rename the automation",
  tidy: () => null,
};

function changeLine(change: Change): string | null {
  const op = typeof change.op === "string" ? change.op : "";
  return Object.hasOwn(CHANGE_LINES, op) ? CHANGE_LINES[op]!(change) : "Make a change";
}

/** Plain names for the rest, so a tool id never reaches the person. */
const PLAIN_TITLES: Record<string, string> = {
  firecrawl_search: "Search the web",
  firecrawl_scrape: "Read a web page",
  generateImage: "Make a picture",
  browser_goto: "Open a web page in the browser",
  start_schedule: "Set up a schedule",
  stop_schedule: "Stop a schedule",
};

const PLAIN_PREFIXES: [prefix: string, title: string][] = [
  ["browser_", "Use the browser"],
  ["firecrawl_", "Look on the web"],
  ["mastra_workspace_", "Work on files"],
];

function plainTitle(name: string): string {
  if (Object.hasOwn(PLAIN_TITLES, name)) return PLAIN_TITLES[name]!;
  return PLAIN_PREFIXES.find(([prefix]) => name.startsWith(prefix))?.[1] ?? "Go ahead";
}

const stepTitle = (given: Args) => {
  const step = (given?.step ?? {}) as { title?: unknown };
  return isText(step.title) ? `"${step.title}"` : "A step written for you";
};

const RUNS_REAL_STEPS = "It runs the real steps, so it takes a while.";

function changeLines(given: Args): string[] {
  const changes = Array.isArray(given?.operations) ? given.operations : [];
  const lines = changes
    .map((change) => changeLine((change ?? {}) as Change))
    .filter((line): line is string => line !== null);
  return lines.length ? lines : ["Tidy the canvas"];
}

function moveWords(given: Args): AskWords {
  const keys = Array.isArray(given?.keys) ? given.keys.filter(isText) : [];
  return {
    question: keys.length === 1 ? "Move this file?" : "Move these files?",
    lines: [
      ...keys.slice(0, 5).map(fileName),
      ...(keys.length > 5 ? [`and ${keys.length - 5} more`] : []),
      `Into ${folderText(given?.toFolder) || "the top of your storage"}`,
    ],
  };
}

function renameWords(given: Args): AskWords {
  const file = isText(given?.key) ? fileName(given.key) : "The file";
  const name = isText(given?.name) ? given.name : "";
  return { question: "Rename this file?", lines: [`${file} becomes "${name}"`] };
}

/** The words for each tool that asks first, from the settings it was given. */
const ASK: Record<string, (given: Args) => AskWords> = {
  change_automation: (given) => ({ question: "Make these changes?", lines: changeLines(given) }),
  create_automation: (given) => ({
    question: "Make a new automation?",
    lines: [isText(given?.name) ? `Called "${given.name}", switched off` : "Switched off"],
  }),
  set_up_follow_on: () => ({
    question: "Add this follow-on?",
    lines: ["It starts by itself whenever the automation finishes."],
  }),
  set_up_workflow: (given) => ({
    question: "Set up this workflow?",
    lines: isText(given?.name) ? [`Called "${given.name}"`] : [],
  }),
  save_team_step: (given) => ({
    question: given?.stepId ? "Change this step?" : "Add this step to your team's steps?",
    lines: [stepTitle(given), "Each run follows the same settings, with no AI."],
  }),
  try_automation: () => ({
    question: "Try this automation on a file?",
    lines: [RUNS_REAL_STEPS, "It runs whether or not the automation is switched on."],
  }),
  try_team_step: (given) => ({
    question: "Try this step on a file?",
    lines: [stepTitle(given), "It runs once, so it takes a moment."],
  }),
  run_on_library_file: (given) => ({
    question: "Run the automation on this file?",
    lines: [
      isText(given?.file) ? `Library file ${given.file}` : "A file in your library",
      RUNS_REAL_STEPS,
    ],
  }),
  switch_automation: (given) =>
    given?.on
      ? {
          question: "Switch this automation on?",
          lines: ["It will then start by itself, with nobody logged in."],
        }
      : { question: "Switch this automation off?", lines: ["It will stop starting by itself."] },
  switch_workflow: (given) =>
    given?.on
      ? {
          question: "Switch this whole workflow on?",
          lines: ["Every automation in it will then start by itself, with nobody logged in."],
        }
      : {
          question: "Switch this whole workflow off?",
          lines: ["None of its automations will start by themselves."],
        },
  make_folder: (given) => ({
    question: "Make this folder?",
    lines: [folderText(given?.path) || "A new folder"],
  }),
  move_files: moveWords,
  rename_file: renameWords,
  firecrawl_search: (given) => ({
    question: "Search the web?",
    lines: isText(given?.query) ? [`For "${given.query}"`] : [],
  }),
  firecrawl_scrape: (given) => ({
    question: "Read this web page?",
    lines: isText(given?.url) ? [given.url] : [],
  }),
  browser_goto: (given) => ({
    question: "Open this page in the browser?",
    lines: isText(given?.url) ? [given.url] : [],
  }),
  generateImage: () => ({ question: "Make a picture?", lines: [] }),
};

/** The question on the card and what exactly would happen, one line each. */
export function askWords(name: string, args: unknown): AskWords {
  const given = (args && typeof args === "object" ? args : undefined) as Args;
  if (Object.hasOwn(ASK, name)) return ASK[name]!(given);
  return { question: `${plainTitle(name)}?`, lines: [] };
}

/** The card shown in place of the approval card once someone answered it. */
function answeredCard(question: string, answer: string) {
  return Card({ children: [CardText(question), CardText(answer)] });
}

type Asked = Extract<ToolDisplayEvent, { kind: "approval" | "approved" | "denied" }>;

function render(event: Asked) {
  const { question, lines } = askWords(event.toolName, event.args);
  if (event.kind === "approved") {
    return answeredCard(question, event.byUser ? `✓ Approved by ${event.byUser}` : "✓ Approved");
  }
  if (event.kind === "denied") {
    return answeredCard(question, event.byUser ? `Not done: ${event.byUser} said no` : "Not done");
  }
  return Card({
    children: [
      CardText(question, { style: "bold" }),
      // One text per line: Teams runs single line breaks in a text block together.
      ...lines.map((line) => CardText(`• ${line}`)),
      Actions([
        Button({ id: `tool_approve:${event.toolCallId}`, label: "Approve", style: "primary" }),
        Button({ id: `tool_deny:${event.toolCallId}`, label: "No", style: "danger" }),
      ]),
    ],
  });
}

/** `toolDisplay` for the chat apps: plain asking cards, every other tool event hidden. */
export const plainToolCards: ToolDisplayFn = (event) => {
  if (event.kind !== "approval" && event.kind !== "approved" && event.kind !== "denied") return;
  return { kind: "post", message: render(event) };
};
