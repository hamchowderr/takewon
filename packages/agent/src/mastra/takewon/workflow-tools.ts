import { createTool } from "@mastra/core/tools";
import { z } from "zod";
import { dashFor, dash, plainError } from "./convex";
import { workingAutomationOf, rememberMade } from "./session-store";
import { automationId, userOf, need } from "./tool-context";

export const setUpFollowOn = createTool({
  id: "set_up_follow_on",
  description:
    "Make one of the ready-made follow-ons describe_automation lists under followOns, wired to start by itself whenever that automation finishes. It comes back switched on unless something it needs is missing; then problem says what the person must add (for example a logo in Settings).",
  inputSchema: z.object({
    automationId,
    followOn: z.string().min(1).describe("The id of a follow-on from describe_automation."),
  }),
  outputSchema: z.object({
    automationId: z.string(),
    address: z.string(),
    on: z.boolean(),
    problem: z.string().nullable(),
  }),
  execute: async (input, ctx) => {
    const { client, session } = dashFor(userOf(ctx));
    const id = need(input.automationId, workingAutomationOf(session));
    try {
      const made = (await client.mutation(dash.automations.automations.setUpFollowOn, {
        automationId: id,
        starterId: input.followOn,
      })) as { automationId: string; on: boolean; problem: string | null };
      rememberMade(userOf(ctx) ?? "", made.automationId);
      return { ...made, address: `/automations/${made.automationId}` };
    } catch (caught) {
      throw new Error(plainError(caught));
    }
  },
});

const reviewInput = z
  .object({
    on: z.boolean().optional(),
    reviewers: z
      .array(z.string())
      .optional()
      .describe(
        "User ids of who decides (the team from describe_automation). Empty: anyone on the team.",
      ),
    timeLimit: z
      .number()
      .min(0)
      .optional()
      .describe("Decide by itself after this long, 6 days at most. 0 waits until someone decides."),
    timeLimitUnit: z.enum(["hours", "days"]).optional(),
    whenTimeUp: z.enum(["reject", "approve"]).optional(),
  })
  .optional();

export const describeWorkflow = createTool({
  id: "describe_workflow",
  description:
    "The workflow an automation is part of: its kind of work, client, whether it is on, who reviews, and its automations with where the review happens. When it is in none, what one made from its chain would start with.",
  inputSchema: z.object({ automationId }),
  execute: async (input, ctx) => {
    const { client, session } = dashFor(userOf(ctx));
    const id = need(input.automationId, workingAutomationOf(session));
    try {
      return await client.query(dash.automations.workflows.describeFor, { automationId: id });
    } catch (caught) {
      throw new Error(plainError(caught));
    }
  },
});

export const setUpWorkflow = createTool({
  id: "set_up_workflow",
  description:
    "Make an automation's chain (it and every automation linked to it) one workflow, or change the workflow it is in: name, kind of work, client, and its one review. While the review is on, Approval steps inside the chain are passed through and one review happens just before the last automations' files go out. Leave out what should stay as it is.",
  inputSchema: z.object({
    automationId,
    name: z.string().min(1).max(80).optional(),
    kind: z
      .enum(["client", "ugc", "own", "quick"])
      .optional()
      .describe(
        "client: client work. ugc: UGC and ads. own: the person's own content. quick: a quick personal job, with no review. Changing it brings that kind's review on or off unless review.on is given too.",
      ),
    clientId: z
      .string()
      .nullable()
      .optional()
      .describe("One of the team's clients, or null for the team."),
    review: reviewInput,
  }),
  execute: async (input, ctx) => {
    const { client, session } = dashFor(userOf(ctx));
    const id = need(input.automationId, workingAutomationOf(session));
    try {
      return await client.mutation(dash.automations.workflows.setUp, {
        automationId: id,
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.kind !== undefined ? { kind: input.kind } : {}),
        ...(input.clientId !== undefined ? { clientId: input.clientId } : {}),
        ...(input.review !== undefined ? { review: input.review } : {}),
      });
    } catch (caught) {
      throw new Error(plainError(caught));
    }
  },
});

export const switchWorkflow = createTool({
  id: "switch_workflow",
  description:
    "Switch every automation in a workflow on or off together. Switching on refuses, naming the automation, while one of them has a problem.",
  inputSchema: z.object({
    workflowId: z.string().min(1).describe("From describe_workflow or set_up_workflow."),
    on: z.boolean(),
  }),
  outputSchema: z.object({ workflowId: z.string(), on: z.boolean() }),
  execute: async (input, ctx) => {
    const { client } = dashFor(userOf(ctx));
    try {
      await client.mutation(dash.automations.workflows.setOn, {
        workflowId: input.workflowId,
        on: input.on,
      });
      return { workflowId: input.workflowId, on: input.on };
    } catch (caught) {
      throw new Error(plainError(caught));
    }
  },
});
