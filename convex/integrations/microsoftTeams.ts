import { ConvexError, v } from "convex/values";
import { components, internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import {
  action,
  internalAction,
  internalMutation,
  internalQuery,
  mutation,
  query,
} from "../_generated/server";
import { isMember, MANAGER_ROLES, requireMember } from "../lib/authz";
import { spendLinkStart, unlinkMember } from "../lib/connections";
import { formAnswer } from "../lib/chatAlerts/toolAnswers";
import { randomHex } from "../lib/crypto";
import {
  TEAMS_SIGN_IN_SCOPES,
  TEAMS_STATE_PREFIX,
  type Kind,
  microsoftLogin,
  redirectUri,
  signInReady,
  botReady,
  teamsInstall,
  globalServiceUrl,
} from "../lib/microsoftTeamsApp/app";
import {
  type TeamsChannel,
  channelsOf,
  keepTeamNames,
  outcome,
} from "../lib/microsoftTeamsApp/channels";
import {
  saveLinkArgs,
  saveTeamsLink,
  finishLinkArgs,
  finishTeamsLink,
} from "../lib/microsoftTeamsApp/link";

/**
 * The agent in Microsoft Teams, and alerts posted to a Teams channel.
 *
 * The dashboard has ONE Teams bot, set up once by whoever runs it: an Azure Bot for the
 * dashboard's Microsoft app (TEAMS_APP_ID, TEAMS_APP_PASSWORD and, for a bot that serves
 * one Microsoft organization, TEAMS_APP_TENANT_ID, here and on the agent server). A team
 * owner signs in with Microsoft once from Settings, which links the team's Microsoft
 * organization to the team, then uploads the dashboard's Teams app to their Teams.
 *
 * Teams says who wrote by their Microsoft account id. A member who connected Microsoft 365
 * is known already; anyone else links their Microsoft account once by signing in. The
 * agent then acts in the dashboard as them, with their rights and nothing more.
 *
 * Sign-ins go through the dashboard's Microsoft app (MICROSOFT_CLIENT_ID and
 * MICROSOFT_CLIENT_SECRET) and come back to /microsoft/callback with a "teams." state.
 */

/** What Settings shows about Teams: the team's organization, alerts and the viewer's link. */
export const forTeam = query({
  args: { organizationId: v.string() },
  handler: async (ctx, args) => {
    if (!(await isMember(ctx, args.organizationId))) return null;
    const { userId, role } = await requireMember(ctx, args.organizationId);
    const tenant = await ctx.db
      .query("teamsTenants")
      .withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId))
      .unique();
    const addedBy = tenant
      ? await ctx.runQuery(components.betterAuth.members.contact, { userId: tenant.addedBy })
      : null;
    const seen = await ctx.db
      .query("teamsTeams")
      .withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId))
      .take(50);
    const me = await ctx.db
      .query("teamsPeople")
      .withIndex("by_member", (q) =>
        q.eq("organizationId", args.organizationId).eq("userId", userId),
      )
      .unique();
    const microsoft = me
      ? null
      : await ctx.db
          .query("microsoftConnections")
          .withIndex("by_member", (q) =>
            q.eq("organizationId", args.organizationId).eq("userId", userId),
          )
          .unique();
    const linked = await ctx.db
      .query("teamsPeople")
      .withIndex("by_member", (q) => q.eq("organizationId", args.organizationId))
      .take(200);
    const fromMicrosoft = await ctx.db
      .query("microsoftConnections")
      .withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId))
      .take(200);
    const people = new Set([
      ...linked.map((one) => one.userId),
      ...fromMicrosoft.map((one) => one.userId),
    ]);
    return {
      ready: signInReady() && botReady(),
      canEdit: MANAGER_ROLES.includes(role),
      install: teamsInstall(),
      organization: tenant
        ? {
            name: tenant.tenantName,
            addedAt: tenant.addedAt,
            addedBy: addedBy?.name ?? null,
            alertChannel: tenant.alertConversationId
              ? { id: tenant.alertConversationId, name: tenant.alertChannelName ?? "Channel" }
              : null,
          }
        : null,
      teamsSeen: seen.map((one) => one.teamName),
      me: me
        ? {
            name: me.name,
            linkedAt: me.linkedAt,
            via: "teams" as const,
            personalChat: Boolean(me.personalConversationId),
          }
        : microsoft
          ? { name: microsoft.msName, linkedAt: microsoft.connectedAt, via: "microsoft" as const }
          : null,
      linkedCount: people.size,
    };
  },
});

/**
 * Starts a Microsoft sign-in from Settings and returns the address to open.
 * "organization" links the signed-in person's Microsoft organization to the team (owners
 * and admins only) and their own account too; "person" links only their own account.
 */
export const startLink = mutation({
  args: {
    organizationId: v.string(),
    kind: v.union(v.literal("organization"), v.literal("person")),
  },
  returns: v.string(),
  handler: async (ctx, args) => {
    const { userId } = await requireMember(
      ctx,
      args.organizationId,
      args.kind === "organization" ? MANAGER_ROLES : undefined,
    );
    if (!signInReady() || !botReady()) {
      throw new ConvexError({
        code: "not_ready",
        message: "Microsoft Teams is not set up on this dashboard yet.",
      });
    }
    const nonce = randomHex();
    await ctx.db.insert("teamsLinkStarts", {
      nonce,
      organizationId: args.organizationId,
      userId,
      kind: args.kind,
      createdAt: Date.now(),
    });
    const url = new URL(`${microsoftLogin()}/oauth2/v2.0/authorize`);
    url.searchParams.set("client_id", process.env.MICROSOFT_CLIENT_ID!);
    url.searchParams.set("response_type", "code");
    url.searchParams.set("redirect_uri", redirectUri());
    url.searchParams.set("response_mode", "query");
    url.searchParams.set("scope", TEAMS_SIGN_IN_SCOPES);
    url.searchParams.set("state", `${TEAMS_STATE_PREFIX}${nonce}`);
    url.searchParams.set("prompt", "select_account");
    return url.toString();
  },
});

/** Unlinks the team's Microsoft organization. The agent stops answering there. */
export const removeOrganization = mutation({
  args: { organizationId: v.string() },
  handler: async (ctx, args) => {
    await requireMember(ctx, args.organizationId, MANAGER_ROLES);
    const tenant = await ctx.db
      .query("teamsTenants")
      .withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId))
      .unique();
    if (tenant) await ctx.db.delete(tenant._id);
    const seen = await ctx.db
      .query("teamsTeams")
      .withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId))
      .take(50);
    for (const one of seen) await ctx.db.delete(one._id);
    const threads = await ctx.db
      .query("teamsReviewThreads")
      .withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId))
      .take(500);
    for (const one of threads) await ctx.db.delete(one._id);
  },
});

/** Forgets the caller's own Microsoft account for Teams on this team. */
export const unlinkMe = mutation({
  args: { organizationId: v.string() },
  handler: async (ctx, args) => await unlinkMember(ctx, "teamsPeople", args.organizationId),
});

/** Uses up a started sign-in. Null when it is unknown or too old. */
export const takeStart = internalMutation({
  args: { nonce: v.string() },
  handler: async (ctx, args) => {
    const row = await spendLinkStart(ctx, "teamsLinkStarts", args.nonce);
    return (
      row && { organizationId: row.organizationId, userId: row.userId, kind: row.kind as Kind }
    );
  },
});

/** Saves what a Microsoft sign-in found. Returns how it went, for the Settings page. */
export const saveLink = internalMutation({
  args: saveLinkArgs,
  returns: v.string(),
  handler: (ctx, args) => saveTeamsLink(ctx, args),
});

/**
 * Finishes a Microsoft sign-in for Teams: reads who signed in and their organization,
 * saves the link, and says where to send them.
 */
export const finishLink = internalAction({
  args: finishLinkArgs,
  returns: v.string(),
  handler: (ctx, args): Promise<string> => finishTeamsLink(ctx, args),
});

// Who wrote in Teams.

export const tenantById = internalQuery({
  args: { tenantId: v.string() },
  handler: async (ctx, args) => {
    return await ctx.db
      .query("teamsTenants")
      .withIndex("by_tenant", (q) => q.eq("tenantId", args.tenantId))
      .unique();
  },
});

/**
 * The link for a Microsoft account on a team: their own Teams link, or else one made now
 * from their Microsoft 365 connection.
 */
export const linkFor = internalMutation({
  args: { aadObjectId: v.string(), organizationId: v.string() },
  handler: async (ctx, args): Promise<Doc<"teamsPeople"> | null> => {
    const link = await ctx.db
      .query("teamsPeople")
      .withIndex("by_aad_user", (q) =>
        q.eq("aadObjectId", args.aadObjectId).eq("organizationId", args.organizationId),
      )
      .unique();
    if (link) return link;
    const connections = await ctx.db
      .query("microsoftConnections")
      .withIndex("by_ms_user", (q) => q.eq("msUserId", args.aadObjectId))
      .take(20);
    const connection = connections.find((one) => one.organizationId === args.organizationId);
    if (!connection) return null;
    const mine = await ctx.db
      .query("teamsPeople")
      .withIndex("by_member", (q) =>
        q.eq("organizationId", args.organizationId).eq("userId", connection.userId),
      )
      .unique();
    // Someone who linked a different Microsoft account on purpose keeps that one.
    if (mine) return null;
    const id: Id<"teamsPeople"> = await ctx.db.insert("teamsPeople", {
      organizationId: args.organizationId,
      userId: connection.userId,
      aadObjectId: args.aadObjectId,
      name: connection.msName,
      linkedAt: Date.now(),
    });
    return await ctx.db.get(id);
  },
});

/** Notes a Microsoft Teams team the bot was seen in, so its channels can take alerts. */
export const sawTeam = internalMutation({
  args: {
    organizationId: v.string(),
    tenantId: v.string(),
    teamId: v.string(),
    teamName: v.string(),
    serviceUrl: v.string(),
  },
  handler: async (ctx, args) => {
    const row = await ctx.db
      .query("teamsTeams")
      .withIndex("by_team", (q) => q.eq("teamId", args.teamId))
      .unique();
    if (row && row.organizationId !== args.organizationId) return;
    if (row) {
      await ctx.db.patch(row._id, {
        teamName: args.teamName || row.teamName,
        serviceUrl: args.serviceUrl,
        seenAt: Date.now(),
      });
    } else {
      await ctx.db.insert("teamsTeams", { ...args, seenAt: Date.now() });
    }
  },
});

// Each member's own chat with the bot, for their own alerts.

/** Keeps where a member's 1:1 chat with the bot is, once it is known. */
export const rememberPersonalChat = internalMutation({
  args: { id: v.id("teamsPeople"), conversationId: v.string(), serviceUrl: v.string() },
  handler: async (ctx, args) => {
    const row = await ctx.db.get(args.id);
    if (!row) return;
    if (
      row.personalConversationId === args.conversationId &&
      row.personalServiceUrl === args.serviceUrl
    ) {
      return;
    }
    await ctx.db.patch(args.id, {
      personalConversationId: args.conversationId,
      personalServiceUrl: args.serviceUrl,
    });
  },
});

/**
 * Where a member's own alerts go in Teams: their 1:1 chat with the bot when it is known,
 * and otherwise enough to start one (their Microsoft account, their organization and an
 * address Teams answers for it).
 */
export const personalTargets = internalQuery({
  args: { organizationId: v.string(), userIds: v.array(v.string()) },
  handler: async (ctx, args) => {
    const tenant = await ctx.db
      .query("teamsTenants")
      .withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId))
      .unique();
    if (!tenant) return [];
    const seen = await ctx.db
      .query("teamsTeams")
      .withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId))
      .first();
    const fallbackServiceUrl = tenant.alertServiceUrl ?? seen?.serviceUrl ?? globalServiceUrl();
    const found: {
      userId: string;
      linkId: Id<"teamsPeople">;
      aadObjectId: string;
      tenantId: string;
      conversationId: string | null;
      serviceUrl: string;
    }[] = [];
    for (const userId of args.userIds) {
      const link = await ctx.db
        .query("teamsPeople")
        .withIndex("by_member", (q) =>
          q.eq("organizationId", args.organizationId).eq("userId", userId),
        )
        .unique();
      if (!link) continue;
      found.push({
        userId,
        linkId: link._id,
        aadObjectId: link.aadObjectId,
        tenantId: tenant.tenantId,
        conversationId: link.personalConversationId ?? null,
        serviceUrl: link.personalServiceUrl ?? fallbackServiceUrl,
      });
    }
    return found;
  },
});

// Alerts in a Teams channel.

export const alertSetup = internalQuery({
  args: { organizationId: v.string() },
  handler: async (ctx, args) => {
    await requireMember(ctx, args.organizationId, MANAGER_ROLES);
    const tenant = await ctx.db
      .query("teamsTenants")
      .withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId))
      .unique();
    const seen = await ctx.db
      .query("teamsTeams")
      .withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId))
      .take(50);
    return { tenant, seen };
  },
});

export const nameTeam = internalMutation({
  args: { id: v.id("teamsTeams"), teamName: v.string() },
  handler: async (ctx, args) => {
    const row = await ctx.db.get(args.id);
    if (row) await ctx.db.patch(args.id, { teamName: args.teamName });
  },
});

/** The channels Settings offers for alerts. Owners and admins only. */
export const channels = action({
  args: { organizationId: v.string() },
  handler: async (ctx, args): Promise<TeamsChannel[] | null> => {
    const setup: { tenant: Doc<"teamsTenants"> | null; seen: Doc<"teamsTeams">[] } =
      await ctx.runQuery(internal.integrations.microsoftTeams.alertSetup, args);
    if (!setup.tenant) return null;
    const found = await channelsOf(setup.seen);
    await keepTeamNames(ctx, found);
    return found?.map(({ id, name, teamName }) => ({ id, name, teamName })) ?? null;
  },
});

/** Picks the channel alerts go to, or none. Owners and admins only. */
export const setAlertChannel = action({
  args: { organizationId: v.string(), channelId: v.union(v.null(), v.string()) },
  returns: outcome,
  handler: async (ctx, args) => {
    const setup: { tenant: Doc<"teamsTenants"> | null; seen: Doc<"teamsTeams">[] } =
      await ctx.runQuery(internal.integrations.microsoftTeams.alertSetup, {
        organizationId: args.organizationId,
      });
    if (!setup.tenant)
      return { ok: false as const, detail: "Link your Microsoft organization first." };
    if (args.channelId === null) {
      await ctx.runMutation(internal.integrations.microsoftTeams.saveAlertChannel, {
        tenantId: setup.tenant._id,
        channel: null,
      });
      return { ok: true as const };
    }
    const found = await channelsOf(setup.seen);
    await keepTeamNames(ctx, found);
    const channel = found?.find((one) => one.id === args.channelId);
    if (!channel) {
      return { ok: false as const, detail: "That channel was not found. Try another." };
    }
    await ctx.runMutation(internal.integrations.microsoftTeams.saveAlertChannel, {
      tenantId: setup.tenant._id,
      channel: {
        id: channel.id,
        serviceUrl: channel.serviceUrl,
        name: channel.teamName ? `${channel.teamName} › ${channel.name}` : channel.name,
      },
    });
    return { ok: true as const };
  },
});

export const saveAlertChannel = internalMutation({
  args: {
    tenantId: v.id("teamsTenants"),
    channel: v.union(
      v.null(),
      v.object({ id: v.string(), serviceUrl: v.string(), name: v.string() }),
    ),
  },
  handler: async (ctx, args) => {
    await ctx.db.patch(args.tenantId, {
      alertConversationId: args.channel?.id,
      alertServiceUrl: args.channel?.serviceUrl,
      alertChannelName: args.channel?.name,
    });
  },
});

/**
 * Who an approval in a Teams alert waits for: each reviewer it names, with their Microsoft
 * account when it is known, so the card tags them and Teams tells them. None when it is
 * for the whole team.
 */
export const alertTags = internalQuery({
  args: { alertId: v.id("alerts") },
  handler: async (ctx, args) => {
    const alert = await ctx.db.get(args.alertId);
    if (!alert?.recipients?.length) return [];
    const team = await ctx.runQuery(components.betterAuth.members.contactsFor, {
      organizationId: alert.organizationId,
    });
    const tagged: { name: string; aadObjectId: string | null }[] = [];
    for (const member of team.members) {
      if (!alert.recipients.includes(member.userId)) continue;
      const link = await ctx.db
        .query("teamsPeople")
        .withIndex("by_member", (q) =>
          q.eq("organizationId", alert.organizationId).eq("userId", member.userId),
        )
        .unique();
      tagged.push({ name: member.name, aadObjectId: link?.aadObjectId ?? null });
    }
    return tagged;
  },
});

/**
 * Approve or Send back pressed on an alert card in Teams. The presser is known by their
 * Microsoft account on the team whose Microsoft organization the press came from; the
 * same rules as the run page then decide whether they may.
 */
export const alertPress = internalMutation({
  args: {
    tenantId: v.string(),
    aadObjectId: v.string(),
    runStepId: v.string(),
    decision: v.union(v.literal("approve"), v.literal("send_back")),
    /** What the person left in the card's inputs (a tool the agent asks about). */
    inputs: v.optional(v.record(v.string(), v.string())),
  },
  handler: async (ctx, args): Promise<{ ok: boolean; message: string }> => {
    const tenant = await ctx.db
      .query("teamsTenants")
      .withIndex("by_tenant", (q) => q.eq("tenantId", args.tenantId))
      .unique();
    const runStepId = ctx.db.normalizeId("runSteps", args.runStepId);
    const step = runStepId ? await ctx.db.get(runStepId) : null;
    if (!tenant || !step || step.organizationId !== tenant.organizationId) {
      return { ok: false, message: "This approval no longer exists." };
    }
    const person: Doc<"teamsPeople"> | null = await ctx.runMutation(
      internal.integrations.microsoftTeams.linkFor,
      { aadObjectId: args.aadObjectId, organizationId: tenant.organizationId },
    );
    if (!person) {
      return {
        ok: false,
        message:
          'To approve from Teams, link your Microsoft account in the dashboard first (Settings, Microsoft Teams, "Link my Microsoft account").',
      };
    }
    return await ctx.runMutation(internal.review.chatAlerts.decideFromChat, {
      runStepId: step._id,
      userId: person.userId,
      decision: args.decision,
      app: "teams",
      ...formAnswer(args.inputs),
    });
  },
});
