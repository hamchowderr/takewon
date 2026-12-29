/**
 * One description of every kind of node an automation can hold: what starts it, what it
 * takes from the step before, what it hands on, and the settings it needs. The canvas
 * builds its step list from this and the agent reads the same list, so a node added here
 * shows up for both.
 */
import {
  allSteps,
  currentTeamSteps,
  getStep,
  isHiddenStep,
  userInputJsonSchema,
} from "@takewon/step-catalog";
import type { StepDefinition } from "@takewon/step-catalog";

import type { Brand, BrandKey } from "./brand";
import { CAPTION_LANGUAGE_SETTING, CAPTION_STYLE_SETTING, isCaptionStep } from "./captions";
import type { AutomationNode } from "./graph";
import { TIME_LIMIT_UNITS, TIME_UP_CHOICES } from "./approval.paid";
import type { StarterTrigger } from "./starters";
import {
  type Carries,
  GROUP_LABELS,
  GROUP_ORDER,
  type JsonSchema,
  type NodeGroup,
  type NodeType,
  withResults,
} from "./registry-types";
import { RUN_AUTOMATION, TRIGGERS } from "./registry-triggers";
import {
  BROLL,
  BROLL_PLAN,
  CAROUSEL,
  CHAPTERS,
  CLIPS,
  MOMENTS,
  MOTION,
  MOTION_PLAN,
  SOUND_EFFECTS,
} from "./registry-media";
import {
  AGENT,
  CLEANUP,
  EDIT_STYLE,
  EXPORT,
  FOOTAGE_CHECK,
  IF,
  SEND,
  SUBTITLES,
  WAIT,
} from "./registry-steps";

const APPROVAL: NodeType = {
  type: "approval",
  role: "action",
  group: "people",
  title: "Approval",
  description:
    "Stops the run until a reviewer approves. The files it was shown carry on to the next step. Reviewers are told in their Inbox and by email, and can approve in Slack, Discord, Microsoft Teams or Telegram once the team connects one. On an automation for a client, the client can approve from their portal. It can decide by itself when nobody does in time.",
  takes: "files",
  gives: "files",
  settings: {
    type: "object",
    properties: {
      reviewers: {
        type: "array",
        items: { type: "string" },
        default: [],
        description:
          "The user ids of the team members asked to approve. Empty means anyone on the team. Team owners and admins can always decide.",
      },
      client: {
        type: "boolean",
        default: false,
        description:
          "Whether the client approves: on an automation set For a client with a portal on, the review waits in the client's portal and their answer decides the step.",
      },
      timeLimit: {
        type: "number",
        exclusiveMinimum: 0,
        description:
          "How long to wait for a decision, in timeLimitUnit. Leave it out to wait until someone decides. 6 days at most.",
      },
      timeLimitUnit: {
        type: "string",
        enum: [...TIME_LIMIT_UNITS],
        default: "hours",
        description: "Whether timeLimit counts hours or days.",
      },
      whenTimeUp: {
        type: "string",
        enum: [...TIME_UP_CHOICES],
        default: "reject",
        description: "What happens when the time limit passes with no decision.",
      },
    },
  },
  automatic: null,
};

function gives(step: StepDefinition): Carries {
  return step.output === "json" ? "data" : step.output;
}

/** A caption step also takes the name of one of the team's caption styles. */
function stepSettings(step: StepDefinition): JsonSchema {
  const settings = userInputJsonSchema(step) as JsonSchema;
  if (!isCaptionStep(step.id)) return settings;
  return {
    ...settings,
    properties: {
      ...settings.properties,
      [CAPTION_STYLE_SETTING]: {
        type: "string",
        description:
          "The name of a caption style from Settings. Leave it and settings blank to use the team's style for the video's shape.",
      },
      ...(step.id === "video-caption"
        ? {
            [CAPTION_LANGUAGE_SETTING]: {
              type: "string",
              description:
                "A language code (such as es, ja or pt-BR) to caption in instead of the language spoken. The words are translated once and still light up as they are said. Leave it blank to caption in the spoken language.",
            },
          }
        : {}),
    },
  };
}

function stepType(step: StepDefinition): NodeType {
  return withResults(
    {
      type: `step:${step.id}`,
      role: "action",
      group: step.category,
      title: step.title,
      description: isCaptionStep(step.id)
        ? `${step.description} Styles itself from the team's caption styles in Settings (one per video shape) and fixes the team's misheard words.`
        : step.description,
      takes: step.listInput ? "files" : step.primaryInput ? "file" : "nothing",
      gives: gives(step),
      settings: stepSettings(step),
      automatic: step.primaryInput ?? step.listInput?.field ?? null,
      ...(step.values ? { makes: Object.keys(step.values) } : {}),
      ...(step.brandInputs ? { brand: step.brandInputs } : {}),
      ...(step.skipsWithout ? { skipsWithout: step.skipsWithout } : {}),
      ...(step.startInputs ? { fromStart: step.startInputs } : {}),
      ...(step.valueInputs
        ? {
            fills: Object.fromEntries(
              Object.entries(step.valueInputs).map(([field, { value }]) => [field, value]),
            ),
          }
        : {}),
    },
    step,
  );
}

/** Every node type, triggers first, then in the order the step list shows them. */
export const NODE_TYPES: NodeType[] = [
  ...TRIGGERS,
  CLIPS,
  MOMENTS,
  CAROUSEL,
  CHAPTERS,
  BROLL,
  BROLL_PLAN,
  MOTION_PLAN,
  MOTION,
  SOUND_EFFECTS,
  CLEANUP,
  FOOTAGE_CHECK,
  SUBTITLES,
  EXPORT,
  IF,
  WAIT,
  AGENT,
  SEND,
  RUN_AUTOMATION,
  EDIT_STYLE,
  ...allSteps.map(stepType),
  APPROVAL,
]
  .map((nodeType) => (nodeType.results ? nodeType : withResults(nodeType)))
  .sort((a, b) => GROUP_ORDER.indexOf(a.group) - GROUP_ORDER.indexOf(b.group));

const byType = new Map(NODE_TYPES.map((nodeType) => [nodeType.type, nodeType]));

/** The team's own steps (step-catalog's `setTeamSteps`), as node types. */
function teamNodeTypes(): NodeType[] {
  return currentTeamSteps().map(stepType);
}

/** Every node type, with the team's own steps after the recipes. */
export function allNodeTypes(): NodeType[] {
  const team = teamNodeTypes();
  if (team.length === 0) return NODE_TYPES;
  return [...NODE_TYPES, ...team].sort(
    (a, b) => GROUP_ORDER.indexOf(a.group) - GROUP_ORDER.indexOf(b.group),
  );
}

export function getNodeType(type: string): NodeType | undefined {
  const found = byType.get(type);
  if (found || !type.startsWith("step:")) return found;
  const step = getStep(type.slice("step:".length));
  return step ? stepType(step) : undefined;
}

/** The types that can be added as steps, grouped for the step list. */
export function actionTypesByGroup(): { group: NodeGroup; label: string; types: NodeType[] }[] {
  return GROUP_ORDER.map((group) => ({
    group,
    label: GROUP_LABELS[group],
    types: allNodeTypes().filter(
      (nodeType) => nodeType.role === "action" && nodeType.group === group,
    ),
  })).filter((entry) => entry.types.length > 0);
}

/** The registry name of a saved node. */
export function typeNameOf(node: Pick<AutomationNode, "kind" | "stepId">): string {
  return node.kind === "step" ? `step:${node.stepId ?? ""}` : node.kind;
}

export function nodeTypeOf(node: Pick<AutomationNode, "kind" | "stepId">): NodeType | undefined {
  return getNodeType(typeNameOf(node));
}

export function triggerTypeOf(trigger: StarterTrigger): NodeType {
  return byType.get(`trigger:${trigger.kind}`)!;
}

/** The saved shape of a node of this type: its kind and, for a toolkit step, the step id. */
export function savedKind(type: string): Pick<AutomationNode, "kind" | "stepId"> | null {
  if (
    type === "approval" ||
    type === "clips" ||
    type === "moments" ||
    type === "carousel" ||
    type === "chapters" ||
    type === "broll" ||
    type === "broll-plan" ||
    type === "motion" ||
    type === "motion-plan" ||
    type === "sound-effects" ||
    type === "cleanup" ||
    type === "footage-check" ||
    type === "subtitles" ||
    type === "export" ||
    type === "if" ||
    type === "wait" ||
    type === "agent" ||
    type === "send" ||
    type === "automation" ||
    type === "edit-style"
  ) {
    return { kind: type };
  }
  if (type.startsWith("step:")) {
    const stepId = type.slice("step:".length);
    return getStep(stepId) && !isHiddenStep(stepId) ? { kind: "step", stepId } : null;
  }
  return null;
}

/** The settings a new node of this type starts with: every default the schema declares. */
export function defaultSettings(nodeType: NodeType): Record<string, unknown> {
  // Toolkit steps apply their own defaults when they run, so a blank stays blank.
  if (nodeType.type.startsWith("step:")) return {};
  const settings: Record<string, unknown> = {};
  for (const [name, property] of Object.entries(nodeType.settings.properties ?? {})) {
    const value = (property as { default?: unknown }).default;
    if (value !== undefined) settings[name] = value;
  }
  return settings;
}

/**
 * Required settings that are still blank and that nothing fills in: not the step before,
 * and not the team's brand. Pass the brand to count what it supplies.
 */
export function missingSettingsOf(
  nodeType: NodeType,
  input: Record<string, unknown>,
  brand?: Brand,
): string[] {
  return (nodeType.settings.required ?? []).filter((name) => {
    if (name === nodeType.automatic) return false;
    const value = input[name];
    const blank =
      value === undefined ||
      value === null ||
      value === "" ||
      (Array.isArray(value) && value.length === 0);
    if (!blank) return false;
    const key = nodeType.brand?.[name];
    return !(key && brand?.[key]);
  });
}

/** The brand items a node still needs set in Settings: required, blank, and not set there. */
export function missingBrandOf(
  nodeType: NodeType,
  input: Record<string, unknown>,
  brand: Brand,
): BrandKey[] {
  return missingSettingsOf(nodeType, input, brand).flatMap((name) => nodeType.brand?.[name] ?? []);
}

/**
 * The brand item a node is passed over without, when the node leaves it empty and the
 * team has not set it: "music" for Music Under Each Variant before any music is added.
 * Null when the node will run.
 */
export function passedOverWithout(
  nodeType: NodeType,
  input: Record<string, unknown>,
  brand: Brand,
): BrandKey | null {
  const name = nodeType.skipsWithout;
  if (!name) return null;
  const value = input[name];
  if (!(value === undefined || value === null || value === "")) return null;
  const key = nodeType.brand?.[name];
  if (key && brand[key]) return null;
  return key ?? null;
}

/** A node's settings with every blank brand setting filled from the team's brand. */
export function withBrand(
  nodeType: NodeType,
  input: Record<string, unknown>,
  brand: Brand,
): Record<string, unknown> {
  const filled = { ...input };
  for (const [name, key] of Object.entries(nodeType.brand ?? {})) {
    const value = filled[name];
    if ((value === undefined || value === null || value === "") && brand[key]) {
      filled[name] = brand[key];
    }
  }
  return filled;
}

/**
 * A node's settings with every blank setting that comes from the file that started the run
 * filled in from it, such as that file's name for a title.
 */
export function withStart(
  nodeType: NodeType,
  input: Record<string, unknown>,
  trigger: Record<string, unknown>,
): Record<string, unknown> {
  const filled = { ...input };
  for (const [name, key] of Object.entries(nodeType.fromStart ?? {})) {
    const value = filled[name];
    if (
      (value === undefined || value === null || value === "") &&
      typeof trigger[key] === "string"
    ) {
      filled[name] = trigger[key];
    }
  }
  return filled;
}

/**
 * The registry as short text for a model: one line per type with what it takes and gives.
 * The full settings of one type come from `getNodeType(type).settings`.
 */
export function nodeTypeIndex(): string {
  return allNodeTypes()
    .map(
      (nodeType) =>
        `${nodeType.type} (${GROUP_LABELS[nodeType.group]}; takes ${nodeType.takes}, gives ${nodeType.gives}${
          nodeType.makes ? `, makes ${nodeType.makes.join(" and ")}` : ""
        }${
          nodeType.brand
            ? `, takes the team's ${Object.values(nodeType.brand).join(" and ")} from Settings`
            : ""
        }${nodeType.fills ? `, uses an earlier ${Object.values(nodeType.fills).join(" and ")}` : ""}${
          nodeType.fromStart
            ? ", fills an empty title from the name of the file that started the run"
            : ""
        }${nodeType.branches ? `, ways out: ${nodeType.branches.join(" and ")}` : ""}${
          nodeType.ask ? `, ask the person for its ${nodeType.ask.join(" and ")}` : ""
        }): ${nodeType.title}. ${nodeType.description}`,
    )
    .join("\n");
}
