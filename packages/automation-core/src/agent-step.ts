/**
 * The Agent step: the team's agent does one job inside an automation, from a prompt the
 * team writes, and answers in a shape the next steps can read. Settings live on the
 * node's `input`; this file reads them with defaults, says what is wrong with them, and
 * works out what the step hands on.
 */

/** What the answer looks like. */
export const AGENT_ANSWERS = ["text", "yes-no", "pick-files", "fields"] as const;
export type AgentAnswer = (typeof AGENT_ANSWERS)[number];

/** The kind of value one answer field holds. */
export const AGENT_FIELD_TYPES = ["text", "number", "yes-no", "list"] as const;
export type AgentFieldType = (typeof AGENT_FIELD_TYPES)[number];

/**
 * How the step works through several files: once per file, each with its own answer, or
 * once for all of them together.
 */
export const AGENT_FILES = ["each", "all"] as const;
export type AgentFiles = (typeof AGENT_FILES)[number];

/** How many files a step set to once per file works on at a time. */
export const AGENT_FILES_AT_ONCE = 3;

export interface AgentField {
  /** How later steps read it: steps.<id>.result.<name>. Lowercase words joined by _. */
  name: string;
  /** What goes in it. The agent reads this. */
  description: string;
  type: AgentFieldType;
}

export interface AgentStepSettings {
  /** The job, with placeholders such as {{trigger.file_name}} filled in at run time. */
  prompt: string;
  /** Extra rules for this step only, like n8n's system message. */
  instructions: string;
  answer: AgentAnswer;
  /**
   * "each": every file gets its own run of the job, its own answer, and goes on with it;
   * one failing leaves the others going. "all": one answer for all the files.
   */
  files: AgentFiles;
  /** The answer's fields, when `answer` is "fields". */
  fields: AgentField[];
  /** Most model calls in one run of the step, tools included. */
  maxRounds: number;
  /** A model to try when the team's model fails, or null for none. */
  fallbackModel: string | null;
  /**
   * Whether the step keeps notes and past answers for its automation, so a later run can
   * use what an earlier one learned. Off unless someone turns it on.
   */
  memory: boolean;
}

export const MIN_AGENT_ROUNDS = 1;
export const MAX_AGENT_ROUNDS = 25;
export const MAX_AGENT_PROMPT = 8000;
export const MAX_AGENT_INSTRUCTIONS = 4000;
export const MAX_AGENT_FIELDS = 12;

export const AGENT_STEP_DEFAULTS: AgentStepSettings = {
  prompt: "",
  instructions: "",
  answer: "text",
  files: "each",
  fields: [],
  maxRounds: 10,
  fallbackModel: null,
  memory: false,
};

const FIELD_NAME = /^[a-z][a-z0-9_]{0,39}$/;

function text(value: unknown, max: number): string {
  return typeof value === "string" ? value.slice(0, max) : "";
}

function field(raw: unknown): AgentField | null {
  if (!raw || typeof raw !== "object") return null;
  const one = raw as Record<string, unknown>;
  const type = AGENT_FIELD_TYPES.includes(one.type as AgentFieldType)
    ? (one.type as AgentFieldType)
    : "text";
  return { name: text(one.name, 40).trim(), description: text(one.description, 300).trim(), type };
}

/** The step's settings, with defaults for anything missing or out of range. */
export function agentStepSettings(input: Record<string, unknown>): AgentStepSettings {
  const answer = AGENT_ANSWERS.includes(input.answer as AgentAnswer)
    ? (input.answer as AgentAnswer)
    : AGENT_STEP_DEFAULTS.answer;
  const rounds = Number(input.maxRounds);
  return {
    prompt: text(input.prompt, MAX_AGENT_PROMPT),
    instructions: text(input.instructions, MAX_AGENT_INSTRUCTIONS),
    answer,
    files: AGENT_FILES.includes(input.files as AgentFiles)
      ? (input.files as AgentFiles)
      : AGENT_STEP_DEFAULTS.files,
    fields: Array.isArray(input.fields)
      ? input.fields
          .slice(0, MAX_AGENT_FIELDS)
          .map(field)
          .filter((one) => one !== null)
      : [],
    maxRounds: Number.isFinite(rounds)
      ? Math.min(MAX_AGENT_ROUNDS, Math.max(MIN_AGENT_ROUNDS, Math.round(rounds)))
      : AGENT_STEP_DEFAULTS.maxRounds,
    fallbackModel:
      typeof input.fallbackModel === "string" && input.fallbackModel.trim()
        ? input.fallbackModel.trim()
        : null,
    memory: input.memory === true,
  };
}

/** Why the step can't run as set, in plain words, or null when it can. */
export function agentStepProblem(settings: AgentStepSettings): string | null {
  if (!settings.prompt.trim()) return "Write the job for the agent in Prompt.";
  if (settings.answer !== "fields") return null;
  if (!settings.fields.length) return "Add at least one answer field, or pick another answer.";
  const seen = new Set<string>();
  for (const one of settings.fields) {
    if (!FIELD_NAME.test(one.name)) {
      return `Answer field "${one.name}" needs a name in lowercase letters, numbers and _, starting with a letter.`;
    }
    if (seen.has(one.name)) return `Two answer fields are called "${one.name}".`;
    seen.add(one.name);
    if (!one.description) return `Say what goes in the answer field "${one.name}".`;
  }
  return null;
}

/** What a later step can read from the answer, as the part after "result.". */
export function agentAnswerReads(
  settings: AgentStepSettings,
): { read: string; description: string }[] {
  switch (settings.answer) {
    case "text":
      return [{ read: "text", description: "The agent's answer." }];
    case "yes-no":
      return [
        { read: "yes", description: "true or false." },
        { read: "why", description: "Why, in a sentence." },
      ];
    case "pick-files":
      return [
        { read: "picked", description: "The names of the files it picked." },
        { read: "why", description: "Why, in a sentence." },
      ];
    case "fields":
      return settings.fields.map((one) => ({ read: one.name, description: one.description }));
  }
}

/** A file as the agent sees it and names it when it picks. */
export interface AgentFile {
  name: string;
  url: string;
}

/**
 * The files the step hands on: every file that reached it, or only the ones it picked
 * when it answers by picking files. A picked name that matches no file is left out.
 */
export function agentHandsOn(
  settings: AgentStepSettings,
  files: AgentFile[],
  answer: Record<string, unknown>,
): string[] {
  if (settings.answer !== "pick-files") return files.map((one) => one.url);
  const picked = new Set(
    Array.isArray(answer.picked) ? answer.picked.filter((one) => typeof one === "string") : [],
  );
  return files.filter((one) => picked.has(one.name)).map((one) => one.url);
}
