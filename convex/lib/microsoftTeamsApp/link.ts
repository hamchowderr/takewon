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

export async function saveTeamsLink(ctx: MutationCtx, args: ObjectType<typeof saveLinkArgs>) {
  const role = await ctx.runQuery(components.betterAuth.members.roleFor, {
    userId: args.userId,
    organizationId: args.organizationId,
  });
  if (!role) return "not_member";
  let result = "linked";
  if (args.tenant) {
    if (!MANAGER_ROLES.includes(role as "owner")) return "not_manager";
    const taken = await ctx.db
      .query("teamsTenants")
      .withIndex("by_tenant", (q) => q.eq("tenantId", args.tenant!.id))
      .unique();
    if (taken && taken.organizationId !== args.organizationId) return "taken";
    const ours = await ctx.db
      .query("teamsTenants")
      .withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId))
      .unique();
    if (ours && ours.tenantId !== args.tenant.id) {
      // A team has one Microsoft organization: a new one replaces the old.
      await ctx.db.delete(ours._id);
    }
    if (taken) await ctx.db.patch(taken._id, { tenantName: args.tenant.name });
    else {
      await ctx.db.insert("teamsTenants", {
        organizationId: args.organizationId,
        tenantId: args.tenant.id,
        tenantName: args.tenant.name,
        addedBy: args.userId,
        addedAt: Date.now(),
      });
    }
    result = "added";
  }
  // One Microsoft account per member, and one member per Microsoft account on a team.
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
  return result;
}

export const finishLinkArgs = { code: v.string(), nonce: v.string() };

export async function finishTeamsLink(
  ctx: ActionCtx,
  args: ObjectType<typeof finishLinkArgs>,
): Promise<string> {
  const start = await ctx.runMutation(internal.microsoftTeams.takeStart, { nonce: args.nonce });
  if (!start) return settingsUrl("expired");
  if (!signInReady()) return settingsUrl("not_ready");
  try {
    const tokenResponse = await fetch(`${microsoftLogin()}/oauth2/v2.0/token`, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: process.env.MICROSOFT_CLIENT_ID ?? "",
        client_secret: process.env.MICROSOFT_CLIENT_SECRET ?? "",
        scope: TEAMS_SIGN_IN_SCOPES,
        grant_type: "authorization_code",
        code: args.code,
        redirect_uri: redirectUri(),
      }).toString(),
    });
    if (!tokenResponse.ok) return settingsUrl("refused");
    const token = (await tokenResponse.json()) as { access_token?: string; id_token?: string };
    if (!token.access_token) return settingsUrl("refused");
    const headers = { authorization: `Bearer ${token.access_token}` };
    const meResponse = await fetch(`${graphBase()}/me`, { headers });
    if (!meResponse.ok) return settingsUrl("refused");
    const me = (await meResponse.json()) as {
      id?: string;
      displayName?: string;
      userPrincipalName?: string;
    };
    if (!me.id) return settingsUrl("refused");
    const tenantId = tenantOfIdToken(token.id_token);
    if (!tenantId || tenantId === PERSONAL_TENANT) return settingsUrl("personal_account");
    let tenant: { id: string; name: string } | undefined;
    if (start.kind === "organization") {
      let name = "Microsoft organization";
      const orgResponse = await fetch(`${graphBase()}/organization?$select=id,displayName`, {
        headers,
      });
      if (orgResponse.ok) {
        const found = (await orgResponse.json()) as {
          value?: { id?: string; displayName?: string }[];
        };
        name = found.value?.find((one) => one.id === tenantId)?.displayName || name;
      }
      tenant = { id: tenantId, name };
    }
    const result = await ctx.runMutation(internal.microsoftTeams.saveLink, {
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
