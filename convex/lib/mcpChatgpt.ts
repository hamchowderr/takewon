import { getNodeType, typeNameOf } from "@takewon/automation-core";
import { RUN_APP_URI } from "./mcpContent";
import { icon } from "./mcpIcons";
import type { McpTool } from "./mcpServer";

/**
 * ChatGPT's directory asks that every operation ChatGPT can set off is a tool of its own,
 * with its own description and inputs (OpenAI app guidelines 6.2b). So in ChatGPT the
 * MCP server works with editing steps only: each has its own tool, automations there are
 * built from them, and start_automation runs only automations made of them. Steps that
 * send files out of takewon (Send to a URL, uploads to other storage), run code, fetch
 * from the web or run other automations stay in takewon itself. Other agents keep every
 * step.
 */

/** The editing steps ChatGPT may use, with the tool that does each one on its own. */
export const CHATGPT_STEPS: { type: string; tool: string }[] = [
  { type: "clips", tool: "make_clips" },
  { type: "moments", tool: "find_best_moments" },
  { type: "cleanup", tool: "clean_up_recording" },
  { type: "chapters", tool: "write_chapters" },
  { type: "subtitles", tool: "translate_subtitles" },
  { type: "broll", tool: "add_broll" },
  { type: "motion", tool: "add_motion_graphics" },
  { type: "sound-effects", tool: "add_sound_effects" },
  { type: "carousel", tool: "carousel_from_video" },
  { type: "step:video-caption", tool: "caption_video" },
  { type: "step:video-reframe", tool: "follow_the_speaker" },
  { type: "step:video-trim", tool: "trim_video" },
  { type: "step:video-cut", tool: "cut_out_of_video" },
  { type: "step:video-background", tool: "change_background" },
  { type: "step:image-thumbnail", tool: "make_thumbnails" },
  { type: "step:media-transcribe", tool: "transcribe" },
  { type: "step:recipe-loudness", tool: "even_out_loudness" },
  { type: "step:recipe-voice-master", tool: "clean_up_voice" },
  { type: "step:recipe-background-music", tool: "add_background_music" },
  { type: "step:recipe-logo", tool: "add_logo" },
  { type: "step:recipe-intro-outro", tool: "add_intro_and_outro" },
  { type: "step:recipe-blur-fill", tool: "fit_with_blurred_background" },
  { type: "step:recipe-length-cuts", tool: "cut_to_lengths" },
];

/** Steps that only steer a run (If, Wait, Approval): they do no work on a file. */
const FLOW = new Set(["if", "wait", "approval"]);

const STEPS = new Set(CHATGPT_STEPS.map((step) => step.type));

/** Whether ChatGPT may add or run a step of this registry type ("trigger:…", "clips", "step:…"). */
export function allowedInChatgpt(type: string): boolean {
  return type.startsWith("trigger:") || FLOW.has(type) || STEPS.has(type);
}

/** The titles of an automation's steps that ChatGPT may not run, in order, each once. */
export function stepsNotForChatgpt(
  nodes: { kind: string; stepId?: string; label?: string }[],
  titleOf: (type: string) => string,
): string[] {
  const names = nodes
    .map((node) => typeNameOf(node as Parameters<typeof typeNameOf>[0]))
    .filter((type) => !allowedInChatgpt(type))
    .map(titleOf);
  return [...new Set(names)];
}

/** The step-type index (one "type (…): …" line each) cut down to what ChatGPT may use. */
export function chatgptIndex(index: string): string {
  return index
    .split("\n")
    .filter((line) => allowedInChatgpt(line.split(" ")[0]))
    .join("\n");
}

export const NOT_IN_CHATGPT =
  "In ChatGPT, automations are built only from editing steps that have their own tool here.";

/** Whether an OAuth client is ChatGPT's: it signs people in back on chatgpt.com or openai.com. */
export function isChatgptClient(redirectUris: string[]): boolean {
  return redirectUris.some((uri) => {
    try {
      const host = new URL(uri).hostname;
      return (
        host === "chatgpt.com" ||
        host.endsWith(".chatgpt.com") ||
        host === "openai.com" ||
        host.endsWith(".openai.com")
      );
    } catch {
      return false;
    }
  });
}

type Schema = { properties?: Record<string, unknown>; required?: string[] };

/**
 * One tool for each editing step ChatGPT may use. Each does that one step on one file, with
 * the step's own settings as its inputs (the file it works on is left out: the run fills
 * it in), and returns the run, for check_run.
 */
export function chatgptStepTools(): McpTool[] {
  return CHATGPT_STEPS.map(({ type, tool }) => {
    const nodeType = getNodeType(type)!;
    const settings = nodeType.settings as Schema;
    const properties = { ...(settings.properties ?? {}) };
    if (nodeType.automatic) delete properties[nodeType.automatic];
    const required = (settings.required ?? []).filter((name) => name !== nodeType.automatic);
    return {
      name: tool,
      title: nodeType.title,
      description: `${nodeType.description} Does this one step now, on one file: an upload (upload_id from list_uploads) or a file link (file_url). The other inputs are its settings; left out, each one takes its default or the team's own from Settings. The files it makes stay in takewon. Returns the run, for check_run.`,
      inputSchema: {
        type: "object",
        properties: {
          upload_id: {
            type: "string",
            description: "One of the team's uploads, from list_uploads.",
          },
          file_url: { type: "string", description: "Or a link to a file, starting with https://." },
          ...properties,
        },
        ...(required.length > 0 ? { required } : {}),
        additionalProperties: false,
      },
      readOnly: false,
      destructive: false,
      openWorld: true,
      appUri: RUN_APP_URI,
      icons: icon("film"),
      outputSchema: {
        type: "object",
        properties: {
          run_id: { type: "string" },
          automation: { type: "string" },
          status: { type: "string" },
          address: { type: "string" },
        },
        required: ["run_id", "automation", "status", "address"],
      },
    };
  });
}

/** The step a ChatGPT step tool does, by the tool's name; undefined for any other tool. */
export function stepOfTool(name: string): string | undefined {
  return CHATGPT_STEPS.find((step) => step.tool === name)?.type;
}

/** The automation a team's one-step runs from ChatGPT are kept under, made on first use. */
export const CHATGPT_EDITS = "Edits From ChatGPT";
