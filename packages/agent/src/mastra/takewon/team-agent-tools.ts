import { createTool } from "@mastra/core/tools";
import { z } from "zod";
import { tryingOf, WOULD_DO_TOOL } from "../lib/try-it";
import { dash, dashFor, plainError } from "./convex";

/**
 * The team's own skills, made and changed by Takewon in a chat (the Agent page's Ask
 * Takewon To Make One, and Ask Takewon To Change It). Nobody writes a skill by hand.
 *
 * Saving only changes the team's draft. The agent goes on using the published version
 * until an owner or admin publishes the draft on the Agent page, so these run without an
 * approval card: publishing is the gate. Every saved skill is checked by the skill check
 * (convex/teamAgent.ts), and a blocked one can never be published.
 */

type ToolCtx =
  { agent?: { resourceId?: string }; requestContext?: { get(key: string): unknown } } | undefined;
const userOf = (ctx: ToolCtx) => ctx?.agent?.resourceId;

function teamOf(ctx: ToolCtx) {
  const { client, session } = dashFor(userOf(ctx));
  if (!session.organizationId) throw new Error("No team is open in takewon.");
  return { client, organizationId: session.organizationId };
}

export const TEAM_AGENT_INSTRUCTIONS = `- The team's own skills: a skill is know-how the agent loads when a job needs it, such as how this team writes hooks or a client's style. When the person asks you to make one, change one or remove one, read the draft with team_agent_draft, then save the WHOLE skill with save_team_skill: a lowercase-hyphen name, "description" saying when to use it (the agent reads only that until it loads the skill), "instructions" saying what to do, step by step, and any "references" pages it needs. Change a skill by saving it again under the same name. This changes only the draft: say that an owner or admin publishes it on the Agent page, where anyone can try it first. Never put secrets, outside addresses to send things to, or wording that tells the agent to skip asking in a skill; the skill check blocks those.`;

const reference = z.object({
  path: z.string().describe('A plain file name such as "style.md" or "references/examples.md".'),
  content: z.string().describe("The page itself, in Markdown."),
});

export const teamAgentDraft = createTool({
  id: "team_agent_draft",
  description:
    "The team's agent as it is in the draft: its instructions and every skill, with each skill's check. Read it before changing a skill.",
  inputSchema: z.object({}),
  execute: async (_input, ctx) => {
    try {
      const { client, organizationId } = teamOf(ctx as ToolCtx);
      return await client.query(dash.teamAgent.draftForAgent, { organizationId });
    } catch (caught) {
      return { error: plainError(caught) };
    }
  },
});

export const saveTeamSkill = createTool({
  id: "save_team_skill",
  description:
    "Save a skill to the team's draft: a new one, or a whole new version of one with the same name. Only owners and admins can. Returns what the skill check found.",
  inputSchema: z.object({
    name: z.string().describe('Lowercase words joined by hyphens, such as "hook-ideas".'),
    description: z
      .string()
      .max(500)
      .describe("When to use it, in one or two sentences. The agent reads this on every turn."),
    instructions: z.string().max(20000).describe("What to do, in Markdown, step by step."),
    references: z.array(reference).max(10).optional(),
    invocable: z
      .boolean()
      .optional()
      .describe('True when people should be able to ask for it by name ("use hook-ideas").'),
  }),
  execute: async (skill, ctx) => {
    try {
      const { client, organizationId } = teamOf(ctx as ToolCtx);
      return await client.mutation(dash.teamAgent.saveSkill, { organizationId, skill });
    } catch (caught) {
      return { error: plainError(caught) };
    }
  },
});

export const removeTeamSkill = createTool({
  id: "remove_team_skill",
  description: "Take a skill out of the team's draft. Only owners and admins can.",
  inputSchema: z.object({ name: z.string() }),
  execute: async ({ name }, ctx) => {
    try {
      const { client, organizationId } = teamOf(ctx as ToolCtx);
      await client.mutation(dash.teamAgent.removeSkill, { organizationId, name });
      return { removed: name };
    } catch (caught) {
      return { error: plainError(caught) };
    }
  },
});

/** While trying (lib/try-it.ts): says what the agent would have made, and makes nothing. */
export const wouldDo = createTool({
  id: WOULD_DO_TOOL,
  description:
    "Only while the person is trying the agent: what you would make or change for real (an automation, a workflow, a run, a folder, a post), in place of doing it.",
  inputSchema: z.object({
    kind: z.enum(["automation", "change", "workflow", "run", "folder", "post", "other"]),
    summary: z
      .string()
      .max(600)
      .describe("What you would make or change, and how, in plain words."),
  }),
  execute: async ({ kind, summary }, ctx) => {
    if (tryingOf((ctx as ToolCtx)?.requestContext) === undefined) {
      return { error: "This is not a try chat. Do it for real with the tool that does it." };
    }
    return { kind, summary, made: false };
  },
});

export const teamAgentTools = {
  team_agent_draft: teamAgentDraft,
  save_team_skill: saveTeamSkill,
  remove_team_skill: removeTeamSkill,
  [WOULD_DO_TOOL]: wouldDo,
};

/** The team-agent tools by name. All run without a card: the draft is not live. */
export const TEAM_AGENT_TOOLS = [
  "team_agent_draft",
  "save_team_skill",
  "remove_team_skill",
] as const;
