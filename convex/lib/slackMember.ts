import { components, internal } from "../_generated/api";
import type { Doc } from "../_generated/dataModel";
import type { ActionCtx } from "../_generated/server";
import { emailOf } from "./slackApi";

/**
 * The team member behind a Slack person: linked by hand in Settings, or else known by their
 * Slack email. `email` is what Slack gave when no link was set, so a refusal can name it.
 */
export async function slackMemberOf(
  ctx: ActionCtx,
  connection: Doc<"slackConnections">,
  token: string,
  slackUserId: string,
) {
  const team = await ctx.runQuery(components.betterAuth.members.contactsFor, {
    organizationId: connection.organizationId,
  });
  const linkedUserId: string | null = await ctx.runQuery(internal.integrations.slack.linkedUserOf, {
    organizationId: connection.organizationId,
    slackTeamId: connection.slackTeamId,
    slackUserId,
  });
  const linked = linkedUserId ? team.members.find((one) => one.userId === linkedUserId) : null;
  if (linked) return { member: linked, email: null };
  const email = await emailOf(token, slackUserId);
  const member = email ? team.members.find((one) => one.email.toLowerCase() === email) : null;
  return { member: member ?? null, email };
}
