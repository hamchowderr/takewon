import { z } from "zod";

/**
 * The agent's hands on the dashboard. Each tool calls the same Convex function the
 * canvas calls, as the signed-in person, so the agent can do nothing they could not do
 * themselves and builds automations out of the same pieces (automation-core's registry
 * and operations).
 *
 * Reads run without asking. Anything that changes an automation asks first
 * (lib/tool-categories.ts), and "Always allow" on one change covers later changes only.
 */

type ToolCtx = { agent?: { resourceId?: string } } | undefined;
export const userOf = (ctx: ToolCtx) => ctx?.agent?.resourceId;

export const automationId = z
  .string()
  .optional()
  .describe("Leave out to mean the automation the person has open on their screen.");

export const described = z.object({
  automationId: z.string(),
  outline: z.string(),
  problems: z.array(z.object({ nodeId: z.string().nullable(), message: z.string() })),
  enabled: z.boolean(),
  music: z.array(z.object({ name: z.string(), value: z.string() })).optional(),
  team: z
    .array(z.object({ userId: z.string(), name: z.string(), role: z.string() }))
    .optional()
    .describe(
      "The team, given when there is an Approval step. Put user ids in its reviewers setting to name who decides; leave it empty for anyone on the team.",
    ),
  followOns: z
    .array(z.object({ id: z.string(), name: z.string(), description: z.string() }))
    .optional()
    .describe(
      "Ready-made automations that go well after this one and are not set up after it yet. Suggest them when it fits, and set one up with set_up_follow_on.",
    ),
});

export function need(id: string | undefined, open: string | null): string {
  const chosen = id ?? open;
  if (!chosen) {
    throw new Error(
      "No automation is open on the dashboard. Call dash_overview to list them, then pass an automationId, or create one.",
    );
  }
  return chosen;
}
