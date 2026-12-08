import type { MutationCtx, QueryCtx } from "../_generated/server";
import * as authz from "./authz";
import { withTeamSteps } from "./teamSteps";

export { MANAGER_ROLES, type TeamCaller, type TeamRole } from "./authz";

/**
 * The membership checks of `./authz`, for functions that work with the team's
 * automations: after the check, the step catalog knows the team's own steps for the
 * rest of the function. Functions that never touch the step catalog use `./authz`,
 * which keeps them from loading it.
 */
export async function requireMember(
  ctx: QueryCtx | MutationCtx,
  organizationId: string,
  allowedRoles?: authz.TeamRole[],
) {
  const member = await authz.requireMember(ctx, organizationId, allowedRoles);
  await withTeamSteps(ctx, organizationId);
  return member;
}

export async function isMember(ctx: QueryCtx | MutationCtx, organizationId: string) {
  const member = await authz.isMember(ctx, organizationId);
  if (member) await withTeamSteps(ctx, organizationId);
  return member;
}

export async function memberOrCaller(
  ctx: QueryCtx | MutationCtx,
  organizationId: string,
  as?: authz.TeamCaller,
) {
  const member = await authz.memberOrCaller(ctx, organizationId, as);
  await withTeamSteps(ctx, organizationId);
  return member;
}
