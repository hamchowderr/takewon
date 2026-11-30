import { components } from "../_generated/api";
import type { QueryCtx } from "../_generated/server";

/** The people on a team, with their names and roles. */
export type TeamMembers = { userId: string; name: string; role: string }[];

export async function membersOf(ctx: QueryCtx, organizationId: string): Promise<TeamMembers> {
  const team = await ctx.runQuery(components.betterAuth.members.contactsFor, { organizationId });
  return team.members;
}
