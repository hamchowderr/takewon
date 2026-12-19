import { components, internal } from "../../_generated/api";
import type { Doc } from "../../_generated/dataModel";
import { decryptSecret } from "../crypto";
import { postBlocks, slackUserByEmail, updateBlocks } from "../slackApi";
import { slackAlert, slackSettled, slackText } from "./chatFormats";
import type { ChatSender } from "./index";

/**
 * Alerts in Slack, through the team's own Slack app: a direct message to each member
 * whose dashboard email is in the team's Slack workspace (that is how Slack people are
 * known), or who linked their Slack account by hand with a code from Settings. Approve and Send back come back through
 * `/slack/actions` (convex/review/chatAlertPresses.ts).
 *
 * A message is kept as "<workspace id>:<conversation>:<ts>".
 */
/** An address that is a Slack account linked by hand, not an email. */
const LINKED = "slack-user:";

export const slackSender: ChatSender = {
  app: "slack",
  async isLinked(ctx, organizationId) {
    const connection = await ctx.db
      .query("slackConnections")
      .withIndex("by_organization", (q) => q.eq("organizationId", organizationId))
      .unique();
    return connection !== null;
  },
  async targets(ctx, organizationId, userIds) {
    const connection = await ctx.db
      .query("slackConnections")
      .withIndex("by_organization", (q) => q.eq("organizationId", organizationId))
      .unique();
    if (!connection) return [];
    const team = await ctx.runQuery(components.betterAuth.members.contactsFor, {
      organizationId,
    });
    // Someone who linked their Slack by hand is reached by that account, not their email.
    const linked = new Map(
      (
        await ctx.runQuery(internal.integrations.slack.linkedSlackUsers, {
          organizationId,
          slackTeamId: connection.slackTeamId,
        })
      ).map((one) => [one.userId, one.slackUserId]),
    );
    return team.members
      .filter(
        (member) => userIds.includes(member.userId) && (linked.has(member.userId) || member.email),
      )
      .map((member) => {
        const slackUserId = linked.get(member.userId);
        return {
          userId: member.userId,
          address: slackUserId ? `${LINKED}${slackUserId}` : member.email,
        };
      });
  },
  async send(ctx, alert, target) {
    const connection: Doc<"slackConnections"> | null = await ctx.runQuery(
      internal.review.chatAlertPresses.slackConnectionOf,
      { organizationId: alert.organizationId },
    );
    if (!connection) return null;
    const token = await decryptSecret(connection.botTokenCipher);
    const slackUserId = target.address.startsWith(LINKED)
      ? target.address.slice(LINKED.length)
      : await slackUserByEmail(token, target.address);
    if (!slackUserId) return null;
    const sent = await postBlocks(token, { channel: slackUserId, ...slackAlert(alert) });
    if (!sent) return null;
    return { ref: `${connection.slackTeamId}:${sent.channel}:${sent.ts}`, text: slackText(alert) };
  },
  async settle(ctx, message, outcome) {
    const [slackTeamId, channel, ts] = message.ref.split(":");
    if (!slackTeamId || !channel || !ts) return;
    const connection: Doc<"slackConnections"> | null = await ctx.runQuery(
      internal.integrations.slack.bySlackTeam,
      { slackTeamId },
    );
    if (!connection) return;
    const token = await decryptSecret(connection.botTokenCipher);
    await updateBlocks(token, { channel, ts }, slackSettled(message.text, outcome));
  },
};
