import { ConvexError, v } from "convex/values";
import { components, internal } from "../_generated/api";
import type { Doc } from "../_generated/dataModel";
import type { ActionCtx, MutationCtx } from "../_generated/server";
import {
  action,
  internalAction,
  internalMutation,
  internalQuery,
  mutation,
  query,
} from "../_generated/server";
import { createAuth } from "../auth";
import { isMember, MANAGER_ROLES, requireMember } from "../lib/authz";
import { decryptSecret, encryptSecret } from "../lib/crypto";
import { cleanPasted, emailOf, whoAmI } from "../lib/slackApi";
import { linkSlackPerson } from "./slackOAuth";
import { connectPageUrl } from "../lib/chatConnect";
import { signingSecretOf, slackAppReady } from "../lib/slackApp";

const outcome = v.union(
  v.object({ ok: v.literal(true) }),
  v.object({ ok: v.literal(false), detail: v.string() }),
);

/** A sign-in the agent uses is made for a day and replaced when it has under an hour left. */
const SESSION_MS = 24 * 60 * 60 * 1000;
const RENEW_MS = 60 * 60 * 1000;

/** What Settings shows about the team's Slack app. Never the token or the secret. */
export const forTeam = query({
  args: { organizationId: v.string() },
  handler: async (ctx, args) => {
    if (!(await isMember(ctx, args.organizationId))) return null;
    const { role } = await requireMember(ctx, args.organizationId);
    const canEdit = MANAGER_ROLES.includes(role);
    const row = await ctx.db
      .query("slackConnections")
      .withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId))
      .unique();
    // With the dashboard's own Slack app, teams add it in one go and paste nothing.
    const oneClick = slackAppReady();
    if (!row) return { connected: false as const, canEdit, oneClick };
    const by = await ctx.runQuery(components.betterAuth.members.contact, {
      userId: row.connectedBy,
    });
    const { userId } = await requireMember(ctx, args.organizationId);
    const mine = await ctx.db
      .query("slackPeople")
      .withIndex("by_member", (q) =>
        q.eq("organizationId", args.organizationId).eq("userId", userId),
      )
      .take(10);
    const linked = mine.find((one) => one.linkedAt && one.slackTeamId === row.slackTeamId);
    return {
      connected: true as const,
      canEdit,
      oneClick,
      myLink: linked ? { linkedAt: linked.linkedAt ?? 0 } : null,
      slackTeamName: row.slackTeamName,
      connectedAt: row.connectedAt,
      connectedBy: by?.name ?? null,
      alertChannel: row.alertChannelId
        ? { id: row.alertChannelId, name: row.alertChannelName ?? row.alertChannelId }
        : null,
    };
  },
});

/**
 * Checks a bot token with Slack and saves it with the app's signing secret, both
 * encrypted. Owners and admins only.
 */
export const connect = action({
  args: { organizationId: v.string(), botToken: v.string(), signingSecret: v.string() },
  returns: outcome,
  handler: async (ctx, args) => {
    const { userId } = await ctx.runQuery(internal.integrations.slack.authorize, {
      organizationId: args.organizationId,
    });
    const botToken = cleanPasted(args.botToken);
    const signingSecret = cleanPasted(args.signingSecret);
    if (!botToken.startsWith("xoxb-")) {
      return {
        ok: false as const,
        detail:
          "That is not a bot token. In your Slack app, open OAuth & Permissions and copy the Bot User OAuth Token, which starts with xoxb-.",
      };
    }
    if (!/^[a-f0-9]{32}$/i.test(signingSecret)) {
      return {
        ok: false as const,
        detail:
          "That is not a signing secret. In your Slack app, open Basic Information and copy the Signing Secret under App Credentials.",
      };
    }
    const check = await whoAmI(botToken);
    if (!check.ok) {
      return {
        ok: false as const,
        detail:
          check.reason === "refused"
            ? "Slack did not accept this token. Install the app to your workspace first, then copy the Bot User OAuth Token again."
            : "Slack could not be reached. Try again in a minute.",
      };
    }
    const saved = await ctx.runMutation(internal.integrations.slack.save, {
      organizationId: args.organizationId,
      slackTeamId: check.identity.teamId,
      slackTeamName: check.identity.teamName,
      botUserId: check.identity.botUserId,
      botTokenCipher: await encryptSecret(botToken),
      signingSecretCipher: await encryptSecret(signingSecret),
      connectedBy: userId,
    });
    if (!saved) {
      return {
        ok: false as const,
        detail: `The ${check.identity.teamName} Slack workspace is already connected to another team on this dashboard.`,
      };
    }
    return { ok: true as const };
  },
});

/** A code made in Settings must reach the Slack app within this long. */
export const LINK_CODE_MS = 15 * 60 * 1000;

/**
 * Makes a one-time code for linking the caller's own Slack account by hand, for someone
 * whose Slack email is not the one they use here. They send "link <code>" to the app.
 */
export const startLink = mutation({
  args: { organizationId: v.string() },
  handler: async (ctx, args) => {
    const { userId } = await requireMember(ctx, args.organizationId);
    const connection = await ctx.db
      .query("slackConnections")
      .withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId))
      .unique();
    if (!connection) {
      throw new ConvexError({ code: "not_ready", message: "Connect the team's Slack app first." });
    }
    const bytes = crypto.getRandomValues(new Uint8Array(5));
    const code = Array.from(bytes, (b) => b.toString(16).padStart(2, "0"))
      .join("")
      .toUpperCase();
    await ctx.db.insert("slackLinkStarts", {
      code,
      organizationId: args.organizationId,
      userId,
      createdAt: Date.now(),
    });
    return { code, expiresAt: Date.now() + LINK_CODE_MS };
  },
});

/** Forgets the caller's own Slack link. Their Slack email is used again. */
export const unlinkMe = mutation({
  args: { organizationId: v.string() },
  handler: async (ctx, args) => {
    const { userId } = await requireMember(ctx, args.organizationId);
    const mine = await ctx.db
      .query("slackPeople")
      .withIndex("by_member", (q) =>
        q.eq("organizationId", args.organizationId).eq("userId", userId),
      )
      .take(10);
    for (const row of mine) await ctx.db.delete(row._id);
  },
});

export type SlackLinkAnswer = { ok: boolean; message: string };

/**
 * Someone sent "link <code>" to a team's Slack app. A code from a member of the team that
 * owns this workspace links the Slack account that sent it to that member. A code works
 * once, and only for a little while.
 */
export const useLinkCode = internalMutation({
  args: { code: v.string(), slackTeamId: v.string(), slackUserId: v.string() },
  handler: async (ctx, args): Promise<SlackLinkAnswer> => {
    const start = await ctx.db
      .query("slackLinkStarts")
      .withIndex("by_code", (q) => q.eq("code", args.code.toUpperCase()))
      .unique();
    const refused = {
      ok: false,
      message:
        'That code didn\'t work. Make a new one in the dashboard (Settings, Slack, "Link my Slack") and send it within 15 minutes.',
    };
    if (!start || start.kind) return refused;
    await ctx.db.delete(start._id);
    if (Date.now() - start.createdAt > LINK_CODE_MS) return refused;
    const connection = await ctx.db
      .query("slackConnections")
      .withIndex("by_slack_team", (q) => q.eq("slackTeamId", args.slackTeamId))
      .unique();
    if (!connection || connection.organizationId !== start.organizationId) return refused;
    await linkSlackPerson(ctx, {
      slackTeamId: args.slackTeamId,
      slackUserId: args.slackUserId,
      organizationId: start.organizationId,
      userId: start.userId,
    });
    const member = await ctx.runQuery(components.betterAuth.members.contact, {
      userId: start.userId,
    });
    return {
      ok: true,
      message: `Linked. I know you as ${member?.name ?? "you"} on the team now, so ask me anything.`,
    };
  },
});

/** The member a Slack account was linked to by hand on this team, or null. */
export const linkedUserOf = internalQuery({
  args: { organizationId: v.string(), slackTeamId: v.string(), slackUserId: v.string() },
  handler: async (ctx, args): Promise<string | null> => {
    const row = await ctx.db
      .query("slackPeople")
      .withIndex("by_slack_user", (q) =>
        q.eq("slackTeamId", args.slackTeamId).eq("slackUserId", args.slackUserId),
      )
      .unique();
    return row?.linkedAt && row.organizationId === args.organizationId ? row.userId : null;
  },
});

/** The Slack accounts members linked by hand on this workspace. */
export const linkedSlackUsers = internalQuery({
  args: { organizationId: v.string(), slackTeamId: v.string() },
  handler: async (ctx, args) => {
    const rows = await ctx.db
      .query("slackPeople")
      .withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId))
      .take(500);
    return rows
      .filter((row) => row.linkedAt && row.slackTeamId === args.slackTeamId)
      .map((row) => ({ userId: row.userId, slackUserId: row.slackUserId }));
  },
});

/** Forgets the team's Slack app. The agent stops answering there. */
export const disconnect = mutation({
  args: { organizationId: v.string() },
  handler: async (ctx, args) => {
    await requireMember(ctx, args.organizationId, MANAGER_ROLES);
    const row = await ctx.db
      .query("slackConnections")
      .withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId))
      .unique();
    if (row) await forget(ctx, row);
  },
});

/** Deletes a workspace's connection, its linked people and its review threads. */
async function forget(ctx: MutationCtx, row: Doc<"slackConnections">) {
  await ctx.db.delete(row._id);
  const people = await ctx.db
    .query("slackPeople")
    .withIndex("by_slack_user", (q) => q.eq("slackTeamId", row.slackTeamId))
    .collect();
  for (const person of people) await ctx.db.delete(person._id);
  const threads = await ctx.db
    .query("slackThreads")
    .withIndex("by_slack_thread", (q) => q.eq("slackTeamId", row.slackTeamId))
    .collect();
  for (const thread of threads) await ctx.db.delete(thread._id);
}

/**
 * The workspace removed the app, or took back its bot token: the saved token is useless,
 * so the connection is deleted as if a manager pressed Disconnect.
 */
export const forgetWorkspace = internalMutation({
  args: { slackTeamId: v.string() },
  handler: async (ctx, args) => {
    const row = await ctx.db
      .query("slackConnections")
      .withIndex("by_slack_team", (q) => q.eq("slackTeamId", args.slackTeamId))
      .unique();
    if (row) await forget(ctx, row);
  },
});

export const authorize = internalQuery({
  args: { organizationId: v.string() },
  handler: async (ctx, args) => {
    return await requireMember(ctx, args.organizationId, MANAGER_ROLES);
  },
});

/** Saves the connection, or returns false when another team already has that workspace. */
export const save = internalMutation({
  args: {
    organizationId: v.string(),
    slackTeamId: v.string(),
    slackTeamName: v.string(),
    botUserId: v.string(),
    botTokenCipher: v.string(),
    signingSecretCipher: v.string(),
    connectedBy: v.string(),
  },
  handler: async (ctx, args) => {
    const taken = await ctx.db
      .query("slackConnections")
      .withIndex("by_slack_team", (q) => q.eq("slackTeamId", args.slackTeamId))
      .unique();
    if (taken && taken.organizationId !== args.organizationId) return false;
    const mine = await ctx.db
      .query("slackConnections")
      .withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId))
      .unique();
    const fields = { ...args, connectedAt: Date.now() };
    if (mine) {
      // A different workspace: the people found in the old one no longer apply.
      if (mine.slackTeamId !== args.slackTeamId) {
        const people = await ctx.db
          .query("slackPeople")
          .withIndex("by_slack_user", (q) => q.eq("slackTeamId", mine.slackTeamId))
          .collect();
        for (const person of people) await ctx.db.delete(person._id);
      }
      // The same workspace keeps the channel review activity goes to.
      const keep =
        mine.slackTeamId === args.slackTeamId
          ? { alertChannelId: mine.alertChannelId, alertChannelName: mine.alertChannelName }
          : {};
      await ctx.db.replace(mine._id, { ...fields, ...keep });
    } else {
      await ctx.db.insert("slackConnections", fields);
    }
    return true;
  },
});

export const bySlackTeam = internalQuery({
  args: { slackTeamId: v.string() },
  handler: async (ctx, args) => {
    return await ctx.db
      .query("slackConnections")
      .withIndex("by_slack_team", (q) => q.eq("slackTeamId", args.slackTeamId))
      .unique();
  },
});

export type Installation = {
  organizationId: string;
  botUserId: string;
  botToken: string;
  signingSecret: string;
};

/** What the agent server needs to take a Slack workspace's events, or null. */
export const installation = internalAction({
  args: { slackTeamId: v.string() },
  handler: async (ctx, args): Promise<Installation | null> => {
    const row: Doc<"slackConnections"> | null = await ctx.runQuery(
      internal.integrations.slack.bySlackTeam,
      args,
    );
    if (!row) return null;
    return {
      organizationId: row.organizationId,
      botUserId: row.botUserId,
      botToken: await decryptSecret(row.botTokenCipher),
      signingSecret: await signingSecretOf(row),
    };
  },
});

export const knownPerson = internalQuery({
  args: { slackTeamId: v.string(), slackUserId: v.string() },
  handler: async (ctx, args) => {
    return await ctx.db
      .query("slackPeople")
      .withIndex("by_slack_user", (q) =>
        q.eq("slackTeamId", args.slackTeamId).eq("slackUserId", args.slackUserId),
      )
      .unique();
  },
});

export const rememberPerson = internalMutation({
  args: {
    slackTeamId: v.string(),
    slackUserId: v.string(),
    organizationId: v.string(),
    userId: v.string(),
    sessionToken: v.string(),
    sessionExpiresAt: v.number(),
  },
  handler: async (ctx, args) => {
    const existing = await ctx.db
      .query("slackPeople")
      .withIndex("by_slack_user", (q) =>
        q.eq("slackTeamId", args.slackTeamId).eq("slackUserId", args.slackUserId),
      )
      .unique();
    // A link made by hand stays one.
    if (existing) await ctx.db.replace(existing._id, { ...args, linkedAt: existing.linkedAt });
    else await ctx.db.insert("slackPeople", args);
  },
});

export type SlackPerson =
  | {
      ok: true;
      userId: string;
      name: string;
      organizationId: string;
      convexToken: string;
    }
  | {
      ok: false;
      reason: "not_connected" | "no_email" | "not_member";
      email: string | null;
      // Where they connect their Slack to their account in one go (Sign in with Slack),
      // when this dashboard has its own Slack app. Null: they link with a code instead.
      connectUrl?: string | null;
    }
  // The team's trial is over, the team or person is blocked, or they have sent a great
  // many messages in a short time. `message` says which, for the person.
  | { ok: false; reason: "refused"; email: null; message: string };

/**
 * Who a Slack user is on the team, matched by email address, with a Convex token that
 * acts as them. The agent then does only what that person could do in the dashboard.
 */
export const person = internalAction({
  args: { slackTeamId: v.string(), slackUserId: v.string() },
  handler: async (ctx, args): Promise<SlackPerson> => {
    const connection: Doc<"slackConnections"> | null = await ctx.runQuery(
      internal.integrations.slack.bySlackTeam,
      {
        slackTeamId: args.slackTeamId,
      },
    );
    if (!connection) return { ok: false, reason: "not_connected", email: null };
    const team = await ctx.runQuery(components.betterAuth.members.contactsFor, {
      organizationId: connection.organizationId,
    });

    const known: Doc<"slackPeople"> | null = await ctx.runQuery(
      internal.integrations.slack.knownPerson,
      args,
    );
    const knownMember =
      known && known.organizationId === connection.organizationId
        ? team.members.find((member) => member.userId === known.userId)
        : undefined;
    // Checked before every reply: each one spends AI tokens.
    const turn = async (userId: string): Promise<SlackPerson | null> => {
      const answer = await ctx.runMutation(internal.team.access.channelTurn, {
        organizationId: connection.organizationId,
        userId,
      });
      return answer.ok
        ? null
        : { ok: false, reason: "refused", email: null, message: answer.message };
    };
    if (known && knownMember && known.sessionExpiresAt - Date.now() > RENEW_MS) {
      const refused = await turn(knownMember.userId);
      if (refused) return refused;
      const convexToken = await tokenFor(ctx, known.sessionToken);
      if (convexToken) {
        return {
          ok: true,
          userId: knownMember.userId,
          name: knownMember.name,
          organizationId: connection.organizationId,
          convexToken,
        };
      }
    }

    // Linked by hand with a code from Settings: known whatever their Slack email says.
    let member = known?.linkedAt ? knownMember : undefined;
    if (!member) {
      const email = await emailOf(await decryptSecret(connection.botTokenCipher), args.slackUserId);
      const connectUrl = slackAppReady()
        ? connectPageUrl("slack", connection.organizationId)
        : null;
      if (!email) return { ok: false, reason: "no_email", email: null, connectUrl };
      member = team.members.find((candidate) => candidate.email.toLowerCase() === email);
      if (!member) return { ok: false, reason: "not_member", email, connectUrl };
    }
    const refused = await turn(member.userId);
    if (refused) return refused;

    const auth = createAuth(ctx);
    const context = await auth.$context;
    const expiresAt = Date.now() + SESSION_MS;
    const session = await context.internalAdapter.createSession(member.userId, true, {
      expiresAt: new Date(expiresAt),
      userAgent: "Slack",
    });
    if (!session)
      throw new ConvexError({ code: "failed", message: "Could not sign in for Slack." });
    const convexToken = await tokenFor(ctx, session.token);
    if (!convexToken) {
      throw new ConvexError({ code: "failed", message: "Could not sign in for Slack." });
    }
    await ctx.runMutation(internal.integrations.slack.rememberPerson, {
      ...args,
      organizationId: connection.organizationId,
      userId: member.userId,
      sessionToken: session.token,
      sessionExpiresAt: expiresAt,
    });
    return {
      ok: true,
      userId: member.userId,
      name: member.name,
      organizationId: connection.organizationId,
      convexToken,
    };
  },
});

/** A short-lived Convex token for a sign-in, as the browser gets one. */
async function tokenFor(ctx: ActionCtx, sessionToken: string): Promise<string | null> {
  try {
    const auth = createAuth(ctx);
    const result = (await auth.api.getConvexToken({
      headers: new Headers({ authorization: `Bearer ${sessionToken}` }),
    })) as { token?: unknown } | null;
    return typeof result?.token === "string" ? result.token : null;
  } catch {
    return null;
  }
}
