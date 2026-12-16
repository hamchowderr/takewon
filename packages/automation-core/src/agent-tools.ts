/**
 * Tools for the Agent step, n8n sub-node style: each is one of the team's toolkit steps the
 * agent may run while it works. The person picks the step, says when to use it, and for each
 * setting either fixes it or lets the agent decide. A tool's files are the ones that reached
 * the Agent step, which the agent names and the run turns back into addresses.
 */
import { getStep } from "@takewon/step-catalog";
import type { AgentFieldType, AgentFile } from "./agent-step";
import { titleCase } from "./insert-data";
import { getNodeType } from "./registry";
import type { NodeType } from "./registry-types";

export interface AgentTool {
  /** The step it runs: "step:<catalog id>". */
  type: string;
  /** What the agent calls it: lowercase words joined by _. */
  name: string;
  /** When the agent should use it. The agent reads this. */
  whenToUse: string;
  /** Settings the person set, which the agent cannot change. */
  fixed: Record<string, unknown>;
  /** Settings the agent fills in each time it uses the tool. */
  decides: string[];
  /** How many times one run of the step may use it. */
  maxUses: number;
  /** A person approves each use first, and may change what the agent decided or say no. */
  askFirst: boolean;
}

/** A setting of the tool as the agent fills it in. */
export interface AgentToolInput {
  name: string;
  description: string;
  type: AgentFieldType;
}

/** What the agent is told about a tool: the agent server's tool description. */
export interface AgentToolSpec {
  name: string;
  description: string;
  inputs: AgentToolInput[];
}

export const MAX_AGENT_TOOLS = 10;
export const MAX_TOOL_USES = 10;
export const DEFAULT_TOOL_USES = 3;
const TOOL_NAME = /^[a-z][a-z0-9_]{0,39}$/;
/** The tool settings the agent reads files by. */
export const TOOL_FILE = "file";
export const TOOL_FILES = "files";

/**
 * The steps a tool can run: the toolkit's own steps, which are one job each. Ready-mades
 * that work in stages, If, Wait, Approval, Edit In A Style and triggers stay canvas steps.
 */
export function agentToolTypes(all: NodeType[]): NodeType[] {
  return all.filter((type) => type.role === "action" && type.type.startsWith("step:"));
}

/**
 * Whether a tool's step sends files out of takewon, such as an upload to the team's cloud
 * storage. A test of the step does not run these: it shows what they would have sent.
 */
export function toolSendsOut(type: string): boolean {
  return type.startsWith("step:") && getStep(type.slice("step:".length))?.category === "storage";
}

/** A step name made into a tool name: "Trim Video" reads trim_video. */
export function toolNameFor(title: string): string {
  const name = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .replace(/^[^a-z]+/, "")
    .slice(0, 40);
  return name || "tool";
}

/**
 * A tool's settings the person can hand to the agent: not the file it works on (the agent
 * names that), not one filled from the file that started the run, and not one only a person
 * decides, such as a platform.
 */
export function toolSettings(nodeType: NodeType): { name: string; schema: JsonProperty }[] {
  const step = getStep(nodeType.type.slice("step:".length));
  const skip = new Set([
    step?.primaryInput ?? "",
    step?.listInput?.field ?? "",
    ...Object.keys(nodeType.fromStart ?? {}),
  ]);
  return Object.entries(nodeType.settings.properties ?? {})
    .filter(([name]) => !skip.has(name))
    .map(([name, schema]) => ({ name, schema: schema as JsonProperty }));
}

/** Whether only a person may set this setting, so it is always fixed. */
export function personOnly(nodeType: NodeType, setting: string): boolean {
  return (nodeType.ask ?? []).includes(setting) || /platform/i.test(setting);
}

interface JsonProperty {
  type?: string | string[];
  description?: string;
  enum?: unknown[];
  title?: string;
}

function inputType(schema: JsonProperty): AgentFieldType {
  const type = Array.isArray(schema.type) ? schema.type[0] : schema.type;
  if (type === "number" || type === "integer") return "number";
  if (type === "boolean") return "yes-no";
  if (type === "array") return "list";
  return "text";
}

function describe(schema: JsonProperty, name: string): string {
  const said = (schema.description ?? schema.title ?? name).trim();
  const choices = Array.isArray(schema.enum)
    ? ` One of: ${schema.enum.map((one) => String(one)).join(", ")}.`
    : "";
  return `${said}${choices}`.slice(0, 300);
}

/** The tools saved on an Agent step's settings, with defaults for anything off. */
export function agentToolsOf(raw: unknown): AgentTool[] {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, MAX_AGENT_TOOLS).flatMap((one): AgentTool[] => {
    if (!one || typeof one !== "object") return [];
    const tool = one as Record<string, unknown>;
    if (typeof tool.type !== "string") return [];
    const uses = Number(tool.maxUses);
    return [
      {
        type: tool.type,
        name: typeof tool.name === "string" ? tool.name.trim().slice(0, 40) : "",
        whenToUse: typeof tool.whenToUse === "string" ? tool.whenToUse.slice(0, 1000) : "",
        fixed:
          tool.fixed && typeof tool.fixed === "object" && !Array.isArray(tool.fixed)
            ? (tool.fixed as Record<string, unknown>)
            : {},
        decides: Array.isArray(tool.decides)
          ? tool.decides.filter((name): name is string => typeof name === "string")
          : [],
        maxUses: Number.isFinite(uses)
          ? Math.min(MAX_TOOL_USES, Math.max(1, Math.round(uses)))
          : DEFAULT_TOOL_USES,
        askFirst: tool.askFirst === true,
      },
    ];
  });
}

/** Why the tools can't be used as set, in plain words, or null when they can. */
export function agentToolsProblem(tools: AgentTool[]): string | null {
  const seen = new Set<string>(["read_skill"]);
  for (const tool of tools) {
    const nodeType = getNodeType(tool.type);
    if (!nodeType || !agentToolTypes([nodeType]).length) {
      return "One of the tools runs a step that is no longer available. Remove it.";
    }
    if (!TOOL_NAME.test(tool.name)) {
      return `The tool "${tool.name}" needs a name in lowercase letters, numbers and _, starting with a letter.`;
    }
    if (seen.has(tool.name)) return `Two tools are called "${tool.name}".`;
    seen.add(tool.name);
    if (!tool.whenToUse.trim()) return `Say when the agent should use "${tool.name}".`;
    const settings = new Set(toolSettings(nodeType).map((one) => one.name));
    for (const name of tool.decides) {
      if (!settings.has(name))
        return `"${tool.name}" lets the agent decide a setting it does not have.`;
      if (personOnly(nodeType, name)) {
        return `Only a person picks "${name}" for "${tool.name}"; set it there.`;
      }
    }
  }
  return null;
}

/** What the agent server is told about one tool. */
export function agentToolSpec(tool: AgentTool): AgentToolSpec {
  const nodeType = getNodeType(tool.type);
  const step = nodeType ? getStep(nodeType.type.slice("step:".length)) : undefined;
  const inputs: AgentToolInput[] = [];
  if (step?.listInput) {
    inputs.push({
      name: TOOL_FILES,
      description:
        "The exact names of the files it works on, from the files that reached this step.",
      type: "list",
    });
  } else if (step?.primaryInput) {
    inputs.push({
      name: TOOL_FILE,
      description: "The exact name of the file it works on, from the files that reached this step.",
      type: "text",
    });
  }
  const settings = nodeType ? toolSettings(nodeType) : [];
  for (const name of tool.decides) {
    const found = settings.find((one) => one.name === name);
    // The agent server takes tool inputs named like answer fields.
    if (!found || name === TOOL_FILE || name === TOOL_FILES || !TOOL_NAME.test(name)) continue;
    inputs.push({ name, description: describe(found.schema, name), type: inputType(found.schema) });
  }
  const what = nodeType ? ` It runs "${nodeType.title}": ${nodeType.description}` : "";
  const asks = tool.askFirst
    ? " A person approves each use first and may change what you sent or say no."
    : "";
  return {
    name: tool.name,
    description:
      `${tool.whenToUse.trim()}${what}${asks} Use it at most ${tool.maxUses} time${tool.maxUses === 1 ? "" : "s"}.`.slice(
        0,
        1000,
      ),
    inputs: inputs.slice(0, 12),
  };
}

/**
 * The job a tool call runs: the person's fixed settings, the ones the agent decided, and
 * the files it named turned back into addresses. Anything else the agent sent is ignored.
 * A problem is told back to the agent, which can try again.
 */
export function agentToolJob(
  tool: AgentTool,
  given: Record<string, unknown>,
  files: AgentFile[],
): { stepId: string; input: Record<string, unknown> } | { problem: string } {
  const stepId = tool.type.slice("step:".length);
  const step = getStep(stepId);
  if (!step) return { problem: `${tool.name} is no longer available.` };
  const input: Record<string, unknown> = { ...tool.fixed };
  for (const name of tool.decides) {
    if (given[name] !== undefined && given[name] !== null && given[name] !== "") {
      input[name] = given[name];
    }
  }
  const urlOf = (name: unknown) => files.find((one) => one.name === name)?.url;
  const known = `The files are: ${files.map((one) => one.name).join(", ") || "none"}.`;
  if (step.listInput) {
    const names = Array.isArray(given[TOOL_FILES]) ? given[TOOL_FILES] : [];
    const urls = names.map(urlOf);
    if (!urls.length || urls.some((url) => !url)) {
      return { problem: `Name the files by their exact names. ${known}` };
    }
    input[step.listInput.field] = urls.map((url) => ({ [step.listInput!.itemKey]: url }));
  } else if (step.primaryInput) {
    const url = urlOf(given[TOOL_FILE]);
    if (!url) return { problem: `Name one file by its exact name. ${known}` };
    input[step.primaryInput] = url;
  }
  return { stepId, input };
}

/** One setting of a tool use a person is asked about. */
export interface AgentToolAskSetting {
  name: string;
  label: string;
  value: unknown;
  /** The agent decided it, so the person may change it before saying yes. */
  mayChange: boolean;
  type: AgentFieldType;
  choices: string[];
}

/** What a person sees when the agent asks to use a tool: which step, on what, and how. */
export interface AgentToolAsk {
  tool: string;
  title: string;
  files: string[];
  settings: AgentToolAskSetting[];
}

/** The ask for one use of a tool, from what the agent sent. */
export function agentToolAsk(tool: AgentTool, given: Record<string, unknown>): AgentToolAsk {
  const nodeType = getNodeType(tool.type);
  const settings = nodeType ? toolSettings(nodeType) : [];
  const files = [
    given[TOOL_FILE],
    ...(Array.isArray(given[TOOL_FILES]) ? given[TOOL_FILES] : []),
  ].filter((name): name is string => typeof name === "string" && name !== "");
  const shown: AgentToolAskSetting[] = [];
  for (const { name, schema } of settings) {
    const decided = tool.decides.includes(name);
    const value = decided ? given[name] : tool.fixed[name];
    if (!decided && (value === undefined || value === "")) continue;
    shown.push({
      name,
      label: schema.title?.trim() || titleCase(name.replace(/_/g, " ")),
      value: value ?? null,
      mayChange: decided,
      type: inputType(schema),
      choices: Array.isArray(schema.enum) ? schema.enum.map((one) => String(one)) : [],
    });
  }
  return { tool: tool.name, title: nodeType?.title ?? tool.name, files, settings: shown };
}
