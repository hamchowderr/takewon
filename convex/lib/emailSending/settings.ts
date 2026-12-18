import { DEFAULT_APP_NAME } from "@takewon/email";
import { v, type ObjectType } from "convex/values";
import { type QueryCtx } from "../../_generated/server";
import { MANAGER_ROLES, requireMember } from "../authz";
import { getEdition } from "../edition";
import { fromEnvironment } from "./sending";

export const getArgs = { organizationId: v.string() };

export async function emailSettings(ctx: QueryCtx, args: ObjectType<typeof getArgs>) {
  const { role } = await requireMember(ctx, args.organizationId);
  const environment = fromEnvironment();
  if (environment) {
    return {
      configured: true,
      source: "deployment" as const,
      fromEmail: environment.fromEmail,
      fromName: environment.fromName,
      apiKeyHint: null,
      failing: null,
      canEdit: false,
    };
  }
  const saved = await ctx.db.query("emailConnections").first();
  // The hosted edition sends from the operator's account, so teams there set nothing.
  const mayManage = getEdition() === "self-hosted" && MANAGER_ROLES.includes(role);
  if (!saved) {
    return {
      configured: false,
      source: null,
      fromEmail: null,
      fromName: null,
      apiKeyHint: null,
      failing: null,
      canEdit: mayManage,
    };
  }
  const own = saved.organizationId === args.organizationId;
  return {
    configured: true,
    source: own ? ("settings" as const) : ("deployment" as const),
    fromEmail: saved.fromEmail,
    fromName: saved.fromName ?? DEFAULT_APP_NAME,
    apiKeyHint: own ? saved.apiKeyHint : null,
    failing: own && saved.status === "failing" ? saved.lastError : null,
    canEdit: mayManage && own,
  };
}
