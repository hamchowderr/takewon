import { v, type ObjectType } from "convex/values";
import { components, internal } from "../../_generated/api";
import { type ActionCtx, type MutationCtx } from "../../_generated/server";
import { MANAGER_ROLES } from "../authz";
import {
  TEAMS_SIGN_IN_SCOPES,
  microsoftLogin,
  graphBase,
  redirectUri,
  signInReady,
  settingsUrl,
  tenantOfIdToken,
  PERSONAL_TENANT,
} from "./app";

export const saveLinkArgs = {
  organizationId: v.string(),
  userId: v.string(),
  aadObjectId: v.string(),
  name: v.string(),
  tenant: v.optional(v.object({ id: v.string(), name: v.string() })),
};

type Tenant = { id: string; name: string };
type Member = { organizationId: string; userId: string };

/** Adds a Microsoft organization to the team, unless another team has it. */
async function saveTenant(
  ctx: MutationCtx,
  member: Member,
  tenant: Tenant,
): Promise<"added" | "taken"> {
  const taken = await ctx.db
    .query("teamsTenants")
    .withIndex("by_tenant", (q) => q.eq("tenantId", tenant.id))
    .unique();
  if (taken && taken.organizationId !== member.organizationId) return "taken";
  const ours = await ctx.db
    .query("teamsTenants")
    .withIndex("by_organization", (q) => q.eq("organizationId", member.organizationId))
    .unique();
  if (ours && ours.tenantId !== tenant.id) {
    // A team has one Microsoft organization: a new one replaces the old.
    await ctx.db.delete(ours._id);
  }
  if (taken) {
    await ctx.db.patch(taken._id, { tenantName: tenant.name });
  } else {
    await ctx.db.insert("teamsTenants", {
      organizationId: member.organizationId,
      tenantId: tenant.id,
      tenantName: tenant.name,
      addedBy: member.userId,
      addedAt: Date.now(),
    });
  }
  return "added";
}

/** One Microsoft account per member, and one member per Microsoft account on a team. */
async function savePerson(ctx: MutationCtx, args: ObjectType<typeof saveLinkArgs>) {
  const mine = await ctx.db
    .query("teamsPeople")
    .withIndex("by_member", (q) =>
      q.eq("organizationId", args.organizationId).eq("userId", args.userId),
    )
    .unique();
  const theirs = await ctx.db
    .query("teamsPeople")
    .withIndex("by_aad_user", (q) =>
      q.eq("aadObjectId", args.aadObjectId).eq("organizationId", args.organizationId),
    )
    .unique();
  if (theirs && theirs.userId !== args.userId) await ctx.db.delete(theirs._id);
  const fields = {
    organizationId: args.organizationId,
    userId: args.userId,
    aadObjectId: args.aadObjectId,
    name: args.name,
    linkedAt: Date.now(),
  };
  if (mine) await ctx.db.replace(mine._id, fields);
  else await ctx.db.insert("teamsPeople", fields);
}

export async function saveTeamsLink(ctx: MutationCtx, args: ObjectType<typeof saveLinkArgs>) {
  const role = await ctx.runQuery(components.betterAuth.members.roleFor, {
    userId: args.userId,
    organizationId: args.organizationId,
  });
  if (!role) return "not_member";
  if (args.tenant) {
    if (!MANAGER_ROLES.includes(role as "owner")) return "not_manager";
    if ((await saveTenant(ctx, args, args.tenant)) === "taken") return "taken";
  }
  await savePerson(ctx, args);
  return args.tenant ? "added" : "linked";
}

export const finishLinkArgs = { code: v.string(), nonce: v.string() };

type Token = { access_token?: string; id_token?: string };
type Me = { id?: string; displayName?: string; userPrincipalName?: string };

/** Trades the sign-in code for tokens; null when Microsoft refuses it. */
async function tokenFor(code: string): Promise<Token | null> {
  const response = await fetch(`${microsoftLogin()}/oauth2/v2.0/token`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: process.env.MICROSOFT_CLIENT_ID ?? "",
      client_secret: process.env.MICROSOFT_CLIENT_SECRET ?? "",
      scope: TEAMS_SIGN_IN_SCOPES,
      grant_type: "authorization_code",
      code,
      redirect_uri: redirectUri(),
    }).toString(),
  });
  return response.ok ? ((await response.json()) as Token) : null;
}

/** The signed-in Microsoft account; null when Graph refuses. */
async function meOf(accessToken: string): Promise<Me | null> {
  const response = await fetch(`${graphBase()}/me`, {
    headers: { authorization: `Bearer ${accessToken}` },
  });
  return response.ok ? ((await response.json()) as Me) : null;
}

/** The Microsoft organization's name, or a plain one when Graph does not say. */
async function tenantNameOf(accessToken: string, tenantId: string): Promise<string> {
  const fallback = "Microsoft organization";
  const response = await fetch(`${graphBase()}/organization?$select=id,displayName`, {
    headers: { authorization: `Bearer ${accessToken}` },
  });
  if (!response.ok) return fallback;
  const found = (await response.json()) as { value?: { id?: string; displayName?: string }[] };
  return found.value?.find((one) => one.id === tenantId)?.displayName || fallback;
}

export async function finishTeamsLink(
  ctx: ActionCtx,
  args: ObjectType<typeof finishLinkArgs>,
): Promise<string> {
  const start = await ctx.runMutation(internal.integrations.microsoftTeams.takeStart, {
    nonce: args.nonce,
  });
  if (!start) return settingsUrl("expired");
  if (!signInReady()) return settingsUrl("not_ready");
  try {
    const token = await tokenFor(args.code);
    if (!token?.access_token) return settingsUrl("refused");
    const me = await meOf(token.access_token);
    if (!me?.id) return settingsUrl("refused");
    const tenantId = tenantOfIdToken(token.id_token);
    if (!tenantId || tenantId === PERSONAL_TENANT) return settingsUrl("personal_account");
    const tenant =
      start.kind === "organization"
        ? { id: tenantId, name: await tenantNameOf(token.access_token, tenantId) }
        : undefined;
    const result = await ctx.runMutation(internal.integrations.microsoftTeams.saveLink, {
      organizationId: start.organizationId,
      userId: start.userId,
      aadObjectId: me.id,
      name: me.displayName || me.userPrincipalName || "Microsoft account",
      ...(tenant ? { tenant } : {}),
    });
    return settingsUrl(result);
  } catch {
    return settingsUrl("unreachable");
  }
}
