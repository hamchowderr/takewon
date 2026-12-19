import {
  BUSINESS_QUESTIONS,
  businessLinks,
  cleanBusiness,
  type Business,
} from "@takewon/automation-core";
import { v } from "convex/values";
import { internal } from "../_generated/api";
import { mutation, query } from "../_generated/server";
import { MANAGER_ROLES, requireMember } from "../lib/authz";
import { cleanPageUrl } from "../lib/pageRecording";
import { DEFAULT_PARALLEL_JOBS } from "../lib/queue";

/**
 * What the team said about its business: what it does, who it is for, what it promises
 * and its links (automation-core business.ts). Asked while setting up and edited on the
 * Agent page, under Knowledge. The agent's brief and the AI steps read it.
 */

const answerArgs = {
  about: v.optional(v.string()),
  audience: v.optional(v.string()),
  promise: v.optional(v.string()),
  links: v.optional(v.string()),
};

async function settingsOf(ctx: Parameters<typeof requireMember>[0], organizationId: string) {
  return await ctx.db
    .query("teamSettings")
    .withIndex("by_organization", (q) => q.eq("organizationId", organizationId))
    .first();
}

/** The answers so far, whether they were given, and whether the caller may change them. */
export const get = query({
  args: { organizationId: v.string() },
  returns: v.object({
    ...answerArgs,
    answered: v.boolean(),
    canEdit: v.boolean(),
  }),
  handler: async (ctx, args) => {
    const { role } = await requireMember(ctx, args.organizationId);
    const saved = (await settingsOf(ctx, args.organizationId))?.business;
    const answers: Business = {};
    for (const { key } of BUSINESS_QUESTIONS) {
      if (saved?.[key]) answers[key] = saved[key];
    }
    return {
      ...answers,
      answered: saved !== undefined,
      canEdit: MANAGER_ROLES.includes(role),
    };
  },
});

/**
 * Saves the answers, all of them at once: one left out is cleared. The first link becomes
 * the team's website for the agent too, as the website asked while setting up did, so a
 * page recording knows where to look. Owners and admins.
 */
export const save = mutation({
  args: { organizationId: v.string(), ...answerArgs },
  returns: v.null(),
  handler: async (ctx, args) => {
    const { userId } = await requireMember(ctx, args.organizationId, MANAGER_ROLES);
    const { organizationId, ...given } = args;
    const answers = cleanBusiness(given);
    const settings = await settingsOf(ctx, organizationId);
    const before = businessLinks(settings?.business?.links)[0];
    const business = { ...answers, updatedAt: Date.now(), updatedBy: userId };
    if (settings) await ctx.db.patch(settings._id, { business });
    else {
      await ctx.db.insert("teamSettings", {
        organizationId,
        maxParallelJobs: DEFAULT_PARALLEL_JOBS,
        business,
      });
    }

    const site = businessLinks(answers.links)[0];
    const url = site ? cleanPageUrl(site) : null;
    if (url && site !== before) {
      await ctx.scheduler.runAfter(0, internal.agent.agentSites.keep, {
        organizationId,
        userId,
        url,
        about: (answers.about ?? "").slice(0, 500),
        share: true,
      });
    }
    return null;
  },
});
