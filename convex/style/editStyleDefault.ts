import { EDIT_STRENGTHS, type EditStrength } from "@takewon/automation-core";
import { ConvexError, v } from "convex/values";

import { mutation, query } from "../_generated/server";
import { MANAGER_ROLES, requireMember } from "../lib/authz";
import { editStyleEntryOf, teamEditStyleOf } from "../lib/editStyles";
import { DEFAULT_PARALLEL_JOBS } from "../lib/queue";

const strengthValidator = v.union(v.literal("light"), v.literal("normal"), v.literal("strong"));

/**
 * The team's default edit style: the one an Edit In A Style step uses when it picks none.
 * Null when the team has not set one, or the style it set is gone.
 */
export const get = query({
  args: { organizationId: v.string() },
  handler: async (ctx, args) => {
    const { role } = await requireMember(ctx, args.organizationId);
    const saved = await teamEditStyleOf(ctx, args.organizationId);
    const entry = saved ? await editStyleEntryOf(ctx, args.organizationId, saved.id) : null;
    return {
      style:
        saved && entry?.kind === "edit_style"
          ? { id: entry.id, name: entry.name, strength: saved.strength }
          : null,
      canEdit: MANAGER_ROLES.includes(role),
    };
  },
});

/** Sets the team's default edit style, or clears it with null. Owners and admins only. */
export const set = mutation({
  args: {
    organizationId: v.string(),
    style: v.union(v.null(), v.string()),
    strength: v.optional(strengthValidator),
  },
  handler: async (ctx, args) => {
    await requireMember(ctx, args.organizationId, MANAGER_ROLES);
    const strength: EditStrength =
      args.strength && EDIT_STRENGTHS.includes(args.strength) ? args.strength : "normal";
    let editStyle: { id: string; strength: EditStrength } | undefined;
    if (args.style !== null) {
      const entry = await editStyleEntryOf(ctx, args.organizationId, args.style);
      if (!entry || entry.kind !== "edit_style") {
        throw new ConvexError({
          code: "invalid_input",
          message: "That edit style is not in your library.",
        });
      }
      editStyle = { id: entry.id, strength };
    }
    const existing = await ctx.db
      .query("teamSettings")
      .withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId))
      .first();
    if (existing) await ctx.db.patch(existing._id, { editStyle });
    else if (editStyle) {
      await ctx.db.insert("teamSettings", {
        organizationId: args.organizationId,
        maxParallelJobs: DEFAULT_PARALLEL_JOBS,
        editStyle,
      });
    }
  },
});
