import {
  type AutomationDraft,
  draftProblems,
  getNodeType,
  nodeTypeIndex,
  outline,
  STARTERS,
} from "@takewon/automation-core";
import { v } from "convex/values";
import type { Doc } from "../_generated/dataModel";
import { internalMutation, internalQuery, type QueryCtx } from "../_generated/server";
import { membersOf } from "../lib/members";
import { brandAndMusicOf } from "../lib/queue";
import { withTeamSteps } from "../lib/teamSteps";
import { operationValidator } from "../tables/validators";
import { fail, workingCopy } from "../lib/automationRules";
import { followOnsOf } from "../lib/automationRules";
import { changeAutomation, createAutomation, withoutReservedKeys } from "../lib/automationEdits";
import { teamAutomation } from "../lib/automationRules";

export const describedValidator = v.object({
  // The automation as short text: what starts it, then each step in running order.
  outline: v.string(),
  // What still stops it running. Empty when it can be switched on.
  problems: v.array(v.object({ nodeId: v.union(v.null(), v.string()), message: v.string() })),
  enabled: v.boolean(),
  // The team's music library: a track's name and the value to put in a music setting to
  // use it. A step that leaves the setting empty uses the first one.
  music: v.optional(v.array(v.object({ name: v.string(), value: v.string() }))),
  // True when what is described is a draft: the live version is different and keeps
  // running until `automations.publish`.
  draft: v.optional(v.boolean()),
  // The team, when the automation has an Approval step: put user ids in its `reviewers`
  // setting to name who decides. Owners and admins can always decide.
  team: v.optional(v.array(v.object({ userId: v.string(), name: v.string(), role: v.string() }))),
  // Ready-made automations that go well after this one and are not set up after it yet.
  // `automations.setUpFollowOn` makes one, wired to start when this one finishes.
  followOns: v.optional(
    v.array(v.object({ id: v.string(), name: v.string(), description: v.string() })),
  ),
});

export async function describeAutomation(ctx: QueryCtx, automation: Doc<"automations">) {
  const draft = workingCopy(automation) as AutomationDraft;
  const { brand, music } = await brandAndMusicOf(
    ctx,
    automation.organizationId,
    automation.clientId,
    automation.brandUserId,
  );
  return {
    outline: outline(draft, brand),
    problems: draftProblems(draft, brand),
    enabled: automation.enabled,
    draft: automation.draft !== undefined,
    music: music.map((track) => ({ name: track.name, value: track.file })),
    ...(await teamFor(ctx, automation.organizationId, draft)),
    ...(await suggestedAfter(ctx, automation)),
  };
}

async function suggestedAfter(ctx: QueryCtx, automation: Doc<"automations">) {
  const { suggestions } = await followOnsOf(ctx, automation);
  if (suggestions.length === 0) return {};
  return {
    followOns: suggestions.flatMap((id) => {
      const starter = STARTERS.find((each) => each.id === id);
      return starter ? [{ id, name: starter.name, description: starter.description }] : [];
    }),
  };
}

export const createAs = internalMutation({
  args: { organizationId: v.string(), userId: v.string(), name: v.string() },
  handler: async (ctx, args) => {
    await withTeamSteps(ctx, args.organizationId);
    return await createAutomation(ctx, args.organizationId, args.userId, args.name);
  },
});

export const changeAs = internalMutation({
  args: {
    organizationId: v.string(),
    userId: v.string(),
    automationId: v.string(),
    operations: v.array(operationValidator),
  },
  handler: async (ctx, args) => {
    const automation = await teamAutomation(ctx, args.organizationId, args.automationId);
    return await changeAutomation(ctx, automation, args.userId, args.operations, true);
  },
});

export const describeAs = internalQuery({
  args: { organizationId: v.string(), automationId: v.string() },
  handler: async (ctx, args) => {
    const automation = await teamAutomation(ctx, args.organizationId, args.automationId);
    return {
      automation_id: automation._id,
      name: workingCopy(automation).name,
      ...(await describeAutomation(ctx, automation)),
    };
  },
});

export const nodeTypesAs = internalQuery({
  args: { organizationId: v.string(), type: v.optional(v.string()) },
  handler: async (ctx, args) => {
    await withTeamSteps(ctx, args.organizationId);
    if (!args.type) return { index: nodeTypeIndex() };
    const found = getNodeType(args.type);
    if (!found) fail("not_found", `There is no step type called ${args.type}.`);
    return { type: withoutReservedKeys(found) };
  },
});

/** The team for an automation with an Approval step, so the agent can name reviewers. */
async function teamFor(ctx: QueryCtx, organizationId: string, draft: AutomationDraft) {
  if (!draft.nodes.some((node) => node.kind === "approval")) return {};
  const members = await membersOf(ctx, organizationId);
  return {
    team: members.map(({ userId, name, role }) => ({ userId, name, role })),
  };
}
