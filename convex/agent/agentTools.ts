import { toolSettingProblem, toolSettingsOf } from "@takewon/automation-core";
import { ConvexError, v } from "convex/values";
import { mutation, query, type MutationCtx, type QueryCtx } from "../_generated/server";
import { MANAGER_ROLES, requireMember } from "../lib/authz";
import { toolSettingValidator } from "../tables/validators";

/**
 * The Agent page's Tools tab: what each of the team's agent tools is set to (use it
 * without asking, ask first, or off). Everyone on the team can see the settings; owners
 * and admins change them. A change applies to the next message, without publishing:
 * the agent server reads it with the rest of the team's brief (lib/agentBrief.ts).
 */
async function teamAgentOf(ctx: QueryCtx | MutationCtx, organizationId: string) {
  return await ctx.db
    .query("teamAgents")
    .withIndex("by_organization", (q) => q.eq("organizationId", organizationId))
    .first();
}

export const get = query({
  args: { organizationId: v.string() },
  handler: async (ctx, args) => {
    const { role } = await requireMember(ctx, args.organizationId);
    const row = await teamAgentOf(ctx, args.organizationId);
    return {
      canEdit: MANAGER_ROLES.includes(role),
      settings: toolSettingsOf(row?.tools),
    };
  },
});

export const set = mutation({
  args: { organizationId: v.string(), tool: v.string(), setting: toolSettingValidator },
  handler: async (ctx, args) => {
    await requireMember(ctx, args.organizationId, MANAGER_ROLES);
    const problem = toolSettingProblem(args.tool, args.setting);
    if (problem) throw new ConvexError({ code: "invalid_input", message: problem });
    const row = await teamAgentOf(ctx, args.organizationId);
    const tools = { ...row?.tools, [args.tool]: args.setting };
    if (row) await ctx.db.patch(row._id, { tools });
    else
      await ctx.db.insert("teamAgents", { organizationId: args.organizationId, latest: 0, tools });
  },
});
