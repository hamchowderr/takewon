import { ConvexError, v } from "convex/values";
import { components, internal } from "../_generated/api";
import { internalAction, internalMutation, mutation } from "../_generated/server";
import type { ActionCtx, MutationCtx } from "../_generated/server";
import { MANAGER_ROLES, requireMember } from "../lib/authz";
import { encryptSecret, randomHex } from "../lib/crypto";
import { slackApiBase } from "../lib/slackApi";
import {
  SLACK_BOT_SCOPES,
  slackAppReady,
  slackOAuthBase,
  slackRedirectUri,
  slackSettingsUrl,
} from "../lib/slackApp";

/**
 * Slack with the dashboard's own Slack app: no tokens to paste.
 *
 * "install" opens Slack's "Add to Slack" screen. Slack sends the person back with a code,
 * which is traded for the workspace's bot token; the workspace is then the team's, and
 * the person who added it is linked to their Slack account at once.
 *
 * "person" is Sign in with Slack, for a teammate whose Slack email is not the one they
 * use here: it proves which Slack account is theirs, and links it. The agent's reply to
 * someone it does not know links to it.
 */

/** A sign-in started here must come back within this long. */
const START_TTL_MS = 15 * 60 * 1000;

type Kind = "install" | "person";

export const start = mutation({
  args: { organizationId: v.string(), kind: v.union(v.literal("install"), v.literal("person")) },
  returns: v.string(),
  handler: async (ctx, args) => {
    const { userId } = await requireMember(
      ctx,
      args.organizationId,
      args.kind === "install" ? MANAGER_ROLES : undefined,
    );
    if (!slackAppReady()) {
      throw new ConvexError({
        code: "not_ready",
        message: "Slack is not set up on this dashboard yet.",
      });
    }
    const connection = await ctx.db
      .query("slackConnections")
      .withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId))
      .unique();
    if (args.kind === "person" && !connection) {
      throw new ConvexError({
        code: "not_ready",
        message: "Your team hasn't added Slack yet. Ask a team owner to add it in Settings.",
      });
    }
    const nonce = randomHex();
    await ctx.db.insert("slackLinkStarts", {
      code: nonce,
      kind: args.kind,
      organizationId: args.organizationId,
      userId,
      createdAt: Date.now(),
    });
    const clientId = process.env.SLACK_CLIENT_ID!.trim();
    if (args.kind === "install") {
      const url = new URL(`${slackOAuthBase()}/oauth/v2/authorize`);
      url.searchParams.set("client_id", clientId);
      url.searchParams.set("scope", SLACK_BOT_SCOPES.join(","));
      url.searchParams.set("redirect_uri", slackRedirectUri());
      url.searchParams.set("state", nonce);
      return url.toString();
    }
    const url = new URL(`${slackOAuthBase()}/openid/connect/authorize`);
    url.searchParams.set("response_type", "code");
    url.searchParams.set("scope", "openid");
    url.searchParams.set("client_id", clientId);
    url.searchParams.set("redirect_uri", slackRedirectUri());
    url.searchParams.set("state", nonce);
    url.searchParams.set("nonce", nonce);
    // Straight to the team's own workspace, so nobody picks the wrong one.
    url.searchParams.set("team", connection!.slackTeamId);
    return url.toString();
  },
});

/** Uses up a started sign-in. Null when it is unknown or too old. */
export const takeStart = internalMutation({
  args: { nonce: v.string() },
  handler: async (ctx, args) => {
    const row = await ctx.db
      .query("slackLinkStarts")
      .withIndex("by_code", (q) => q.eq("code", args.nonce))
      .unique();
    if (!row || !row.kind) return null;
    await ctx.db.delete(row._id);
    if (Date.now() - row.createdAt > START_TTL_MS) return null;
    return { organizationId: row.organizationId, userId: row.userId, kind: row.kind as Kind };
  },
});

/**
 * Links a Slack account to a member of the team that has its workspace. One Slack account
 * per member and one member per Slack account. The link is kept whatever their Slack
 * email says.
 */
export async function linkSlackPerson(
  ctx: MutationCtx,
  args: { slackTeamId: string; slackUserId: string; organizationId: string; userId: string },
): Promise<void> {
  const existing = await ctx.db
    .query("slackPeople")
    .withIndex("by_slack_user", (q) =>
      q.eq("slackTeamId", args.slackTeamId).eq("slackUserId", args.slackUserId),
    )
    .unique();
  if (existing) await ctx.db.delete(existing._id);
  const theirs = await ctx.db
    .query("slackPeople")
    .withIndex("by_member", (q) =>
      q.eq("organizationId", args.organizationId).eq("userId", args.userId),
    )
    .take(10);
  for (const row of theirs) await ctx.db.delete(row._id);
  await ctx.db.insert("slackPeople", {
    ...args,
    sessionToken: "",
    sessionExpiresAt: 0,
    linkedAt: Date.now(),
  });
}

/** Links a Slack account after Sign in with Slack, or after adding the app. */
export const linkPerson = internalMutation({
  args: {
    slackTeamId: v.string(),
    slackUserId: v.string(),
    organizationId: v.string(),
    userId: v.string(),
  },
  returns: v.string(),
  handler: async (ctx, args) => {
    const role = await ctx.runQuery(components.betterAuth.members.roleFor, {
      userId: args.userId,
      organizationId: args.organizationId,
    });
    if (!role) return "not_member";
    const connection = await ctx.db
      .query("slackConnections")
      .withIndex("by_slack_team", (q) => q.eq("slackTeamId", args.slackTeamId))
      .unique();
    if (!connection || connection.organizationId !== args.organizationId) return "wrong_workspace";
    await linkSlackPerson(ctx, args);
    return "linked";
  },
});

type SlackAnswer = Record<string, unknown> & { ok?: boolean };

async function slackForm(method: string, params: Record<string, string>, bearer?: string) {
  const response = await fetch(`${slackApiBase()}${method}`, {
    method: "POST",
    headers: {
      "content-type": "application/x-www-form-urlencoded",
      ...(bearer ? { authorization: `Bearer ${bearer}` } : {}),
    },
    body: new URLSearchParams(params).toString(),
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) return null;
  return (await response.json()) as SlackAnswer;
}

/**
 * Whether the workspace is on Slack's free plan. Only Slack's own "free" answer counts:
 * an Enterprise organization, for one, is not asked for its plan and answers with an error.
 */
async function onFreePlan(botToken: string): Promise<boolean> {
  const billing = await slackForm("team.billing.info", {}, botToken);
  return billing?.ok === true && billing.plan === "free";
}

/** What adding the app gave back, or null when Slack refused or left something out. */
export function installOf(answer: SlackAnswer | null) {
  const team = answer?.team as { id?: string; name?: string } | undefined;
  const installer = answer?.authed_user as { id?: string } | undefined;
  const botToken = typeof answer?.access_token === "string" ? answer.access_token : "";
  const botUserId = typeof answer?.bot_user_id === "string" ? answer.bot_user_id : "";
  if (!answer?.ok || !team?.id || !botToken || !botUserId) return null;
  return {
    slackTeamId: team.id,
    slackTeamName: team.name ?? team.id,
    installerId: installer?.id,
    botToken,
    botUserId,
  };
}

/** The Slack person and workspace Sign in with Slack proved, or null. */
export function signedInOf(me: SlackAnswer | null) {
  const slackUserId = me?.["https://slack.com/user_id"];
  const slackTeamId = me?.["https://slack.com/team_id"];
  if (!me?.ok || typeof slackUserId !== "string" || typeof slackTeamId !== "string") return null;
  return { slackUserId, slackTeamId };
}

type Started = { organizationId: string; userId: string };
type Client = Record<string, string>;

/** Adds the app to the workspace: saves its bot and links the person who added it. */
async function finishInstall(ctx: ActionCtx, started: Started, client: Client) {
  const install = installOf(await slackForm("oauth.v2.access", client));
  if (!install) return slackSettingsUrl("refused");
  // Slack asks apps that run automations to stay out of workspaces on its free plan.
  // The app is taken back out of a free workspace at once, and nothing is saved.
  if (await onFreePlan(install.botToken)) {
    await slackForm("auth.revoke", {}, install.botToken).catch(() => null);
    return slackSettingsUrl("free_plan");
  }
  const saved = await ctx.runMutation(internal.integrations.slack.save, {
    organizationId: started.organizationId,
    slackTeamId: install.slackTeamId,
    slackTeamName: install.slackTeamName,
    botUserId: install.botUserId,
    botTokenCipher: await encryptSecret(install.botToken),
    // Empty: requests are checked with this dashboard's app's signing secret.
    signingSecretCipher: "",
    connectedBy: started.userId,
  });
  if (!saved) return slackSettingsUrl("taken");
  if (install.installerId) {
    await ctx.runMutation(internal.integrations.slackOAuth.linkPerson, {
      slackTeamId: install.slackTeamId,
      slackUserId: install.installerId,
      organizationId: started.organizationId,
      userId: started.userId,
    });
  }
  return slackSettingsUrl("added");
}

/** Sign in with Slack: links the Slack account the person proved is theirs. */
async function finishSignIn(ctx: ActionCtx, started: Started, client: Client) {
  const token = await slackForm("openid.connect.token", client);
  const accessToken = typeof token?.access_token === "string" ? token.access_token : "";
  if (!token?.ok || !accessToken) return slackSettingsUrl("refused");
  const signedIn = signedInOf(await slackForm("openid.connect.userInfo", {}, accessToken));
  if (!signedIn) return slackSettingsUrl("refused");
  const result = await ctx.runMutation(internal.integrations.slackOAuth.linkPerson, {
    ...signedIn,
    organizationId: started.organizationId,
    userId: started.userId,
  });
  return slackSettingsUrl(result);
}

/**
 * Finishes adding the app or Sign in with Slack: trades the code with Slack, saves what
 * it found, and says where to send the person.
 */
export const finish = internalAction({
  args: { code: v.string(), state: v.string() },
  returns: v.string(),
  handler: async (ctx, args): Promise<string> => {
    const started = await ctx.runMutation(internal.integrations.slackOAuth.takeStart, {
      nonce: args.state,
    });
    if (!started) return slackSettingsUrl("expired");
    if (!slackAppReady()) return slackSettingsUrl("not_ready");
    const client = {
      client_id: process.env.SLACK_CLIENT_ID!.trim(),
      client_secret: process.env.SLACK_CLIENT_SECRET!.trim(),
      code: args.code,
      redirect_uri: slackRedirectUri(),
    };
    try {
      return started.kind === "install"
        ? await finishInstall(ctx, started, client)
        : await finishSignIn(ctx, started, client);
    } catch {
      return slackSettingsUrl("unreachable");
    }
  },
});
