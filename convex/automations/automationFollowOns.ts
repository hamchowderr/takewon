import {
  type ChainMember,
  followOnTrigger,
  isFollowOn,
  getNodeType,
  STARTERS,
  chainGroup,
} from "@takewon/automation-core";
import { v } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import { internalMutation, type MutationCtx, query } from "../_generated/server";
import { planFor } from "../lib/plan";
import { requireMember } from "../lib/teamAuthz";
import { brandOf } from "../lib/queue";
import { NOT_IN_CHATGPT, stepsNotForChatgpt } from "../lib/mcpChatgpt";
import { recordVersion } from "../lib/versions";
import { edgeValidator, nodeValidator, triggerValidator } from "../tables/validators";
import { automationProblem, fail, loadForMember, randomToken } from "../lib/automationRules";

import { followOnsOf } from "../lib/automationRules";
import { teamAutomation } from "../lib/automationRules";
import { followOnsAmong } from "../lib/automationRules";

const followOnsValidator = v.object({
  // The team's automations that already start when this one finishes.
  following: v.array(
    v.object({
      automationId: v.id("automations"),
      name: v.string(),
      enabled: v.boolean(),
      when: v.union(v.literal("done"), v.literal("failed"), v.literal("either")),
    }),
  ),
  // Ready-made automations made to run after this one that the team has not set up after it.
  suggestions: v.array(v.string()),
});

/**
 * What goes on after an automation: the team's automations that already start when it
 * finishes, and the ready-made follow-ons that suit it and are not set up after it yet.
 */
export const followOns = query({
  args: { automationId: v.id("automations") },
  returns: followOnsValidator,
  handler: async (ctx, args) => {
    const { automation } = await loadForMember(ctx, args.automationId);
    return await followOnsOf(ctx, automation);
  },
});

const chainViewValidator = v.object({
  // From the automations nothing starts to the last ones started.
  columns: v.array(v.array(v.id("automations"))),
  links: v.array(
    v.object({
      from: v.id("automations"),
      to: v.id("automations"),
      how: v.union(v.literal("done"), v.literal("failed"), v.literal("either"), v.literal("step")),
    }),
  ),
  automations: v.array(
    v.object({
      automationId: v.id("automations"),
      name: v.string(),
      enabled: v.boolean(),
      trigger: triggerValidator,
      nodes: v.array(nodeValidator),
      edges: v.array(edgeValidator),
      lastRun: v.union(
        v.object({
          runId: v.id("runs"),
          status: v.union(
            v.literal("running"),
            v.literal("waiting"),
            v.literal("done"),
            v.literal("failed"),
            v.literal("cancelled"),
          ),
          at: v.number(),
        }),
        v.null(),
      ),
      // Ready-made follow-ons that would go well after it and are not set up yet.
      suggestions: v.array(v.string()),
    }),
  ),
});

/**
 * Every automation linked to this one, however far along, with how each starts the
 * next, for showing them together on one page. Shows the saved versions, which are the
 * ones that run.
 */
export const chainView = query({
  args: { automationId: v.id("automations") },
  returns: chainViewValidator,
  handler: async (ctx, args) => {
    const { automation } = await loadForMember(ctx, args.automationId);
    const team = await ctx.db
      .query("automations")
      .withIndex("by_organization", (q) => q.eq("organizationId", automation.organizationId))
      .take(500);
    const members: ChainMember[] = team.map((each) => ({
      id: each._id,
      name: each.name,
      trigger: each.trigger as ChainMember["trigger"],
      moreTriggers: each.moreTriggers,
      nodes: each.nodes,
    }));
    const { columns, links } = chainGroup(members, automation._id);
    const byId = new Map(team.map((each) => [each._id as string, each]));
    const automations = [];
    for (const id of columns.flat()) {
      const each = byId.get(id)!;
      const last = await ctx.db
        .query("runs")
        .withIndex("by_automation", (q) => q.eq("automationId", each._id))
        .order("desc")
        .first();
      automations.push({
        automationId: each._id,
        name: each.name,
        enabled: each.enabled,
        trigger: each.trigger,
        nodes: each.nodes,
        edges: each.edges,
        lastRun: last ? { runId: last._id, status: last.status, at: last._creationTime } : null,
        suggestions: followOnsAmong(team, each).suggestions,
      });
    }
    return {
      columns: columns.map((column) => column.map((id) => byId.get(id)!._id)),
      links: links.map((link) => ({
        from: byId.get(link.from)!._id,
        to: byId.get(link.to)!._id,
        how: link.how,
      })),
      automations,
    };
  },
});

/**
 * For the home page: a few follow-ons that would carry on from the team's automations that
 * are on, one per automation first and no ready-made twice.
 */
export const teamFollowOns = query({
  args: { organizationId: v.string() },
  returns: v.array(
    v.object({
      automationId: v.id("automations"),
      automationName: v.string(),
      starterId: v.string(),
    }),
  ),
  handler: async (ctx, args) => {
    await requireMember(ctx, args.organizationId);
    const team = await ctx.db
      .query("automations")
      .withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId))
      .take(500);
    const on = team
      .filter((automation) => automation.enabled)
      .sort((a, b) => b.updatedAt - a.updatedAt);
    const picked: { automationId: Id<"automations">; automationName: string; starterId: string }[] =
      [];
    const used = new Set<string>();
    for (const automation of on) {
      const next = followOnsAmong(team, automation).suggestions.find((id) => !used.has(id));
      if (!next) continue;
      used.add(next);
      picked.push({
        automationId: automation._id,
        automationName: automation.name,
        starterId: next,
      });
      if (picked.length === 3) break;
    }
    return picked;
  },
});

/**
 * Makes a ready-made follow-on that starts when `automationId` finishes, built and wired
 * in one go. It is switched on unless something it needs, such as a logo, is missing.
 */
export const madeFollowOnValidator = v.object({
  automationId: v.id("automations"),
  // Switched on straight away, unless something it needs is missing: then `problem` says what.
  on: v.boolean(),
  problem: v.union(v.null(), v.string()),
});

export async function makeFollowOn(
  ctx: MutationCtx,
  automation: Doc<"automations">,
  userId: string,
  starterId: string,
) {
  const starter = STARTERS.find((each) => each.id === starterId);
  if (!starter) fail("not_found", "Unknown starter.");
  if (!isFollowOn(starter)) {
    fail("invalid_input", `${starter.name} starts by itself, not after another automation.`);
  }
  const team = await ctx.db
    .query("automations")
    .withIndex("by_organization", (q) => q.eq("organizationId", automation.organizationId))
    .take(500);
  // Two of the same follow-on, after different automations, are told apart by name.
  const taken = team.some((other) => other.name.toLowerCase() === starter.name.toLowerCase());
  const name = (taken ? `${starter.name} after ${automation.name}` : starter.name).slice(0, 80);
  const content = {
    name,
    trigger: followOnTrigger(starter, automation._id),
    nodes: starter.nodes,
    edges: starter.edges,
  };
  const brand = await brandOf(
    ctx,
    automation.organizationId,
    automation.clientId,
    automation.brandUserId,
  );
  const { features } = await planFor(ctx);
  const problem = automationProblem(content.trigger, content.nodes, content.edges, brand, features);
  const automationId = await ctx.db.insert("automations", {
    organizationId: automation.organizationId,
    ...content,
    // Made for the same client, or the same person's kit, it uses that brand like the one
    // it follows.
    ...(automation.clientId ? { clientId: automation.clientId } : {}),
    ...(automation.brandUserId ? { brandUserId: automation.brandUserId } : {}),
    starterId: starter.id,
    enabled: problem === null,
    hookToken: randomToken(),
    nextRunAt: null,
    createdBy: userId,
    updatedAt: Date.now(),
  });
  await recordVersion(
    ctx,
    { _id: automationId, organizationId: automation.organizationId },
    content,
    {
      userId,
      source: "created",
    },
  );
  return { automationId, on: problem === null, problem };
}

export const setUpFollowOnAs = internalMutation({
  args: {
    organizationId: v.string(),
    userId: v.string(),
    automationId: v.string(),
    starterId: v.string(),
    /** ChatGPT: only a follow-on made of editing steps is set up (it starts switched on). */
    editingOnly: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const automation = await teamAutomation(ctx, args.organizationId, args.automationId);
    const starter = STARTERS.find((each) => each.id === args.starterId);
    if (args.editingOnly && starter) {
      const others = stepsNotForChatgpt(starter.nodes, (type) => getNodeType(type)?.title ?? type);
      if (others.length > 0) {
        fail(
          "invalid_input",
          `${NOT_IN_CHATGPT} "${starter.name}" also has ${others.join(", ")}, so it can only be set up in takewon.`,
        );
      }
    }
    return await makeFollowOn(ctx, automation, args.userId, args.starterId);
  },
});
