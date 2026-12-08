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
export type AskWords = { question: string; lines: string[] };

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

function changeLine(change: Record<string, unknown>): string | null {
  switch (change.op) {
    case "add":
      return isText(change.label) ? `Add the step "${change.label}"` : "Add a step";
    case "remove": {
      const ids = Array.isArray(change.ids) ? change.ids.length : 1;
      return `Remove ${count(ids, "step", "steps")}`;
    }
    case "connect":
      return "Join two steps";
    case "disconnect":
      return "Take away the line between two steps";
    case "set": {
      const fields = Object.keys((change.settings as object | undefined) ?? {}).length;
      return `Change ${count(fields, "setting", "settings")} of a step`;
    }
    case "use":
      return "Choose which file a step works on";
    case "rename":
      return isText(change.label) ? `Rename a step to "${change.label}"` : "Rename a step";
    case "meet":
      return "Choose how files meet at a step";
    case "switch":
      return "Switch a step on or off";
    case "duplicate":
      return "Copy steps";
    case "trigger":
      return "Change what starts it";
    case "addTrigger":
      return "Add another way to start it";
    case "removeTrigger":
      return "Remove a trigger";
    case "name":
      return isText(change.name)
        ? `Rename the automation to "${change.name}"`
        : "Rename the automation";
    case "tidy":
      return null;
    default:
      return "Make a change";
  }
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

/** The question on the card and what exactly would happen, one line each. */
export function askWords(name: string, args: unknown): AskWords {
  const given = (args && typeof args === "object" ? args : undefined) as Args;
  switch (name) {
    case "change_automation": {
      const changes = Array.isArray(given?.operations) ? given.operations : [];
      const lines = changes
        .map((change) => changeLine((change ?? {}) as Record<string, unknown>))
        .filter((line): line is string => line !== null);
      return { question: "Make these changes?", lines: lines.length ? lines : ["Tidy the canvas"] };
    }
    case "create_automation":
      return {
        question: "Make a new automation?",
        lines: [isText(given?.name) ? `Called "${given.name}", switched off` : "Switched off"],
      };
    case "set_up_follow_on":
      return {
        question: "Add this follow-on?",
        lines: ["It starts by itself whenever the automation finishes."],
      };
    case "set_up_workflow":
      return {
        question: "Set up this workflow?",
        lines: isText(given?.name) ? [`Called "${given.name}"`] : [],
      };
    case "save_team_step": {
      const step = (given?.step ?? {}) as { title?: unknown };
      return {
        question: given?.stepId ? "Change this step?" : "Add this step to your team's steps?",
        lines: [
          isText(step.title) ? `"${step.title}"` : "A step written for you",
          "Each run follows the same settings, with no AI.",
        ],
      };
    }
    case "try_automation":
      return {
        question: "Try this automation on a file?",
        lines: [
          "It runs the real steps, so it takes a while.",
          "It runs whether or not the automation is switched on.",
        ],
      };
    case "try_team_step": {
      const step = (given?.step ?? {}) as { title?: unknown };
      return {
        question: "Try this step on a file?",
        lines: [
          isText(step.title) ? `"${step.title}"` : "A step written for you",
          "It runs once, so it takes a moment.",
        ],
      };
    }
    case "run_on_library_file":
      return {
        question: "Run the automation on this file?",
        lines: [
          isText(given?.file) ? `Library file ${given.file}` : "A file in your library",
          "It runs the real steps, so it takes a while.",
        ],
      };
    case "switch_automation":
      return {
        question: given?.on ? "Switch this automation on?" : "Switch this automation off?",
        lines: [
          given?.on
            ? "It will then start by itself, with nobody logged in."
            : "It will stop starting by itself.",
        ],
      };
    case "switch_workflow":
      return {
        question: given?.on ? "Switch this whole workflow on?" : "Switch this whole workflow off?",
        lines: [
          given?.on
            ? "Every automation in it will then start by itself, with nobody logged in."
            : "None of its automations will start by themselves.",
        ],
      };
    case "make_folder":
      return {
        question: "Make this folder?",
        lines: [folderText(given?.path) || "A new folder"],
      };
    case "move_files": {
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
    case "rename_file":
      return {
        question: "Rename this file?",
        lines: [
          `${isText(given?.key) ? fileName(given.key) : "The file"} becomes "${isText(given?.name) ? given.name : ""}"`,
        ],
      };
    case "firecrawl_search":
      return {
        question: "Search the web?",
        lines: isText(given?.query) ? [`For "${given.query}"`] : [],
      };
    case "firecrawl_scrape":
    case "browser_goto":
      return {
        question:
          name === "browser_goto" ? "Open this page in the browser?" : "Read this web page?",
        lines: isText(given?.url) ? [given.url] : [],
      };
    case "generateImage":
      return { question: "Make a picture?", lines: [] };
    default:
      return { question: `${plainTitle(name)}?`, lines: [] };
  }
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
