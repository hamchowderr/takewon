import type { StepCategory, StepDefinition } from "@takewon/step-catalog";
import type { BrandKey } from "./brand";

/** What moves along a connection. Only files do today; "data" is a step's JSON result. */
export type Carries = "nothing" | "file" | "files" | "data";

export type NodeGroup = "trigger" | "ready-made" | "logic" | "people" | StepCategory;

export interface JsonSchema {
  type?: string;
  properties?: Record<string, unknown>;
  required?: string[];
  [key: string]: unknown;
}

export interface NodeType {
  /**
   * Stable name: "trigger:upload", "approval", "clips", "moments", "chapters", "broll",
   * "broll-plan", "motion", "sound-effects", "cleanup", "footage-check", "subtitles", "export",
   * "if", "wait", "send", "automation", "edit-style", or "step:<catalog id>".
   * Never rename one that has shipped.
   */
  type: string;
  role: "trigger" | "action";
  group: NodeGroup;
  title: string;
  /** One or two sentences in plain language. Also what the agent reads to choose a node. */
  description: string;
  /** What it needs from the step before. */
  takes: Carries;
  /** What it hands to the next step. */
  gives: Carries;
  /** JSON Schema of the settings a person or the agent fills in. */
  settings: JsonSchema;
  /** The setting the step before fills in by itself, when there is one. */
  automatic: string | null;
  /** Named text or data it makes for later steps, such as "transcript". */
  makes?: string[];
  /** Settings filled by a named value from an earlier step when left empty. */
  fills?: Record<string, string>;
  /** Settings filled from the team's brand kit on the Brand page when left empty. */
  brand?: Record<string, BrandKey>;
  /**
   * A setting the step is passed over without, such as the music it lays under a video:
   * left empty and not in the team's brand, the run makes nothing there.
   */
  skipsWithout?: string;
  /**
   * Settings filled from the file that started the run when left empty, such as its name.
   * Nobody fills these in; they are not shown as settings.
   */
  fromStart?: Record<string, "file_name">;
  /**
   * Settings only the person can decide, such as which platform clips are for. The agent
   * asks for these before building rather than picking them itself.
   */
  ask?: string[];
  /**
   * The ways out of it, when it has more than one. Every connection from it names one,
   * and each way hands on only the files that went that way.
   */
  branches?: string[];
  /**
   * What a later step can read from it, each as the part after "steps.<node id>." in a
   * placeholder, such as "urls" or "result.tempo", with what is there.
   */
  results?: NodeResult[];
}

export interface NodeResult {
  read: string;
  description: string;
}

/** Fills in `results` from what a node type gives. Triggers are read as trigger.* instead. */
export function withResults(nodeType: NodeType, step?: StepDefinition): NodeType {
  if (nodeType.role === "trigger") return nodeType;
  const results: NodeResult[] = [];
  if (nodeType.gives === "file" || nodeType.gives === "files") {
    results.push(
      { read: "url", description: "The first file it hands on." },
      { read: "urls", description: "Every file it hands on, as a list." },
    );
  }
  for (const [path, description] of Object.entries(step?.results ?? {})) {
    results.push({
      read: path ? `result.${path}` : "result",
      description: `${description}. Only there when the step ran as one job.`,
    });
  }
  return { ...nodeType, results };
}

export const GROUP_LABELS: Record<NodeGroup, string> = {
  trigger: "Starts the automation",
  "ready-made": "Ready-made",
  logic: "Logic",
  video: "Video",
  audio: "Audio",
  media: "Media",
  image: "Image",
  recipe: "Recipes",
  team: "Your team's steps",
  ffmpeg: "Custom edits",
  code: "Code",
  storage: "Storage",
  people: "People",
};

/** The order groups are listed in. */
export const GROUP_ORDER: NodeGroup[] = [
  "trigger",
  "ready-made",
  "logic",
  "video",
  "audio",
  "media",
  "image",
  "recipe",
  "team",
  "ffmpeg",
  "code",
  "storage",
  "people",
];
