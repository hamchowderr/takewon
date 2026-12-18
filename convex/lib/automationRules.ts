import {
  approvalSettings,
  type AutomationDraft,
  type AutomationEdge,
  type AutomationNode,
  type Brand,
  BRAND_WORDS,
  type ChainMember,
  chainLoop,
  followProblem,
  loopWords,
  targetOf,
  getPlatform,
  graphProblem,
  logicProblem,
  missingBrandOf,
  missingSettings,
  nodeTypeOf,
  scheduleProblem,
  tidyTriggers,
  triggersOf,
  triggersProblem,
  starterOf,
  followOnsFor,
  followOnsByEnd,
} from "@takewon/automation-core";
import { getStep } from "@takewon/step-catalog";
import { ConvexError } from "convex/values";
import type { Doc } from "../_generated/dataModel";
import { type MutationCtx, type QueryCtx } from "../_generated/server";
import { FEATURE_LABELS, type Feature } from "@takewon/license";
import { planFor } from "./plan";
import { requireMember } from "./authz";
import { brandOf } from "./queue";
import { withTeamSteps } from "./teamSteps";
import { storageConnection } from "./bucket";
import { multiTriggerOf, scheduleTimesOf, triggersOfKind, watchStartOf } from "./triggers";

export const READ_LINK_SECONDS = 7 * 24 * 60 * 60;

export function randomToken(): string {
  return `${crypto.randomUUID()}${crypto.randomUUID()}`.replace(/-/g, "");
}

export function fail(code: string, message: string): never {
  throw new ConvexError({ code, message });
}

export async function loadForMember(
  ctx: Parameters<typeof requireMember>[0],
  automationId: Doc<"automations">["_id"],
) {
  const automation = await ctx.db.get(automationId);
  if (!automation) fail("not_found", "This automation no longer exists.");
  const member = await requireMember(ctx, automation.organizationId);
  return { automation, ...member };
}

export type Version = Pick<
  Doc<"automations">,
  "name" | "trigger" | "moreTriggers" | "triggerStarts" | "nodes" | "edges"
>;

export function versionOf(source: Version): Version {
  return {
    name: source.name,
    trigger: source.trigger,
    ...(source.moreTriggers?.length ? { moreTriggers: source.moreTriggers } : {}),
    ...(source.triggerStarts ? { triggerStarts: source.triggerStarts } : {}),
    nodes: source.nodes,
    edges: source.edges,
  };
}

/** The fields to write with a new live version; `moreTriggers` and the rest go when unused. */
export function liveFields(
  automation: Doc<"automations">,
  version: Version,
  enabled: boolean,
): Partial<Doc<"automations">> {
  return {
    ...version,
    moreTriggers: version.moreTriggers,
    triggerStarts: version.triggerStarts,
    multiTrigger: multiTriggerOf(version),
    ...scheduleTimesOf(automation, version, enabled),
    watchFrom: watchStartOf(automation, version, enabled),
  };
}

/** What the editor and the agent work on: the draft when there is one, else the live version. */
export function workingCopy(automation: Doc<"automations">): Version {
  return versionOf(automation.draft ?? automation);
}

export async function storageProblem(
  ctx: Parameters<typeof requireMember>[0],
  organizationId: string,
  trigger: Doc<"automations">["trigger"],
): Promise<string | null> {
  if (trigger.kind !== "folder" && trigger.kind !== "upload") return null;
  const storage = await storageConnection(ctx, organizationId);
  return storage ? null : "Connect a toolkit in Settings, under Toolkit, first.";
}

/** Whether any of the version's triggers needs the team's storage, and it is not there. */
export async function storageProblemOf(
  ctx: Parameters<typeof requireMember>[0],
  organizationId: string,
  version: Pick<Version, "trigger" | "moreTriggers">,
): Promise<string | null> {
  for (const { trigger } of triggersOf(version as AutomationDraft)) {
    const problem = await storageProblem(ctx, organizationId, trigger);
    if (problem) return problem;
  }
  return null;
}

/** Problems that stop an automation being switched on or run. Null when there are none. */
export function automationProblem(
  trigger: Doc<"automations">["trigger"],
  nodes: AutomationNode[],
  edges: AutomationEdge[],
  brand: Brand,
  /** The paid features this copy has (convex/lib/plan.ts). */
  features: readonly Feature[],
  more: Pick<Version, "moreTriggers" | "triggerStarts"> = {},
): string | null {
  const graph = graphProblem(nodes, edges);
  if (graph) return graph;
  for (const node of nodes) {
    if (node.kind === "step" && !getStep(node.stepId ?? "")) {
      return "One of the steps is no longer in the catalog.";
    }
    if (node.kind === "clips" && !getPlatform(node.input.platform)) {
      return "Pick a platform for the clips.";
    }
    const nodeType = nodeTypeOf(node);
    const title = node.label ?? nodeType?.title ?? "A step";
    const fromBrand = nodeType ? missingBrandOf(nodeType, node.input, brand) : [];
    if (fromBrand.length > 0) {
      return `${title} needs your team's ${fromBrand.map((key) => BRAND_WORDS[key]).join(" and ")}. Add it on the Brand page.`;
    }
    if (missingSettings(node, brand).length > 0) {
      return `${title} still needs its settings. Select it on the canvas.`;
    }
    const logic = logicProblem(node);
    if (logic) return `${title}: ${logic}`;
    // Anyone can approve their own runs; asking named teammates is the paid Approvals feature.
    if (
      node.kind === "approval" &&
      approvalSettings(node.input).reviewers.length > 0 &&
      !features.includes("approvals")
    ) {
      return `${title}: asking named reviewers is part of ${FEATURE_LABELS.approvals}, which needs a takewon licence key.`;
    }
  }
  const all = { trigger, ...more, nodes, edges } as AutomationDraft;
  for (const each of triggersOf(all)) {
    const problem = oneTriggerProblem(each.trigger);
    if (problem) return problem;
  }
  return triggersProblem(all);
}

function oneTriggerProblem(trigger: Doc<"automations">["trigger"]): string | null {
  if (trigger.kind === "schedule") return scheduleProblem(trigger.schedule);
  if (trigger.kind === "finished") return followProblem(trigger);
  if (trigger.kind === "folder" && trigger.prefix.length > 500)
    return "That folder name is too long.";
  return null;
}

/** `automationProblem` for a whole version. */
export function versionProblem(
  version: Version,
  brand: Brand,
  features: readonly Feature[],
): string | null {
  return automationProblem(version.trigger, version.nodes, version.edges, brand, features, version);
}

export function checked(version: Version): Version {
  const name = version.name.trim().slice(0, 80);
  if (!name) fail("invalid_input", "Give the automation a name.");
  if (JSON.stringify(version.nodes).length > 400_000) {
    fail("invalid_input", "This automation's settings are too large to save.");
  }
  return versionOf(tidyTriggers({ ...versionOf(version), name } as AutomationDraft) as Version);
}

export async function problemOf(
  ctx: MutationCtx,
  automation: Doc<"automations">,
  version: Version,
): Promise<string | null> {
  const { organizationId } = automation;
  await withTeamSteps(ctx, organizationId);
  return (
    versionProblem(
      version,
      await brandOf(ctx, organizationId, automation.clientId, automation.brandUserId),
      (await planFor(ctx)).features,
    ) ??
    (await storageProblemOf(ctx, organizationId, version)) ??
    (await linkProblem(ctx, automation, version))
  );
}

/**
 * What is wrong with the other automations this one runs or follows: one that is gone,
 * or links that would make automations start each other in a loop.
 */
export async function linkProblem(
  ctx: QueryCtx,
  automation: Doc<"automations">,
  version: Version,
): Promise<string | null> {
  const targets = version.nodes.flatMap((node) => targetOf(node) ?? []);
  const followedIds = triggersOfKind(version, "finished").map(
    ({ trigger }) => trigger.automationId,
  );
  if (targets.length === 0 && followedIds.length === 0) return null;
  const team = await ctx.db
    .query("automations")
    .withIndex("by_organization", (q) => q.eq("organizationId", automation.organizationId))
    .take(500);
  const ids = new Set(team.map((other) => other._id as string));
  if (targets.some((id) => !ids.has(id))) {
    return "A Run an automation step points at an automation that no longer exists. Pick another.";
  }
  if (followedIds.some((followed) => followed && !ids.has(followed))) {
    return "The automation this one waits for no longer exists. Pick another.";
  }
  // Every other automation as it will run (its draft too, which may be published later),
  // with this one as it is about to be saved.
  const members: ChainMember[] = team.flatMap((other) => {
    if (other._id === automation._id) return [];
    const versions = other.draft ? [other, other.draft] : [other];
    return versions.map((each) => ({
      id: other._id,
      name: other.name,
      trigger: each.trigger,
      moreTriggers: each.moreTriggers,
      nodes: each.nodes,
    }));
  });
  members.push({
    id: automation._id,
    name: version.name,
    trigger: version.trigger,
    moreTriggers: version.moreTriggers,
    nodes: version.nodes,
  });
  const loop = chainLoop(automation._id, members);
  return loop ? loopWords(loop) : null;
}

/**
 * The team's most recently changed automation made from one of `starterIds`, earlier ones
 * in the list first, or null when the team has none of them.
 */
export async function followedBy(
  ctx: QueryCtx,
  organizationId: string,
  starterIds: string[],
): Promise<string | null> {
  const team = await ctx.db
    .query("automations")
    .withIndex("by_organization", (q) => q.eq("organizationId", organizationId))
    .take(500);
  for (const id of starterIds) {
    const made = team
      .filter((automation) => starterOf(automation) === id)
      .sort((a, b) => b.updatedAt - a.updatedAt)[0];
    if (made) return made._id;
  }
  return null;
}

export async function followOnsOf(ctx: QueryCtx, automation: Doc<"automations">) {
  const team = await ctx.db
    .query("automations")
    .withIndex("by_organization", (q) => q.eq("organizationId", automation.organizationId))
    .take(500);
  return followOnsAmong(team, automation);
}

// For the MCP server (mcp.ts), which has already checked who is asking and their team.
// Changes it makes are always kept as a draft, for someone to publish in the dashboard.

export async function teamAutomation(ctx: QueryCtx, organizationId: string, automationId: string) {
  const id = ctx.db.normalizeId("automations", automationId);
  const automation = id ? await ctx.db.get(id) : null;
  if (!automation || automation.organizationId !== organizationId) {
    fail(
      "not_found",
      "There is no automation with that id on this team. list_automations gives the ids.",
    );
  }
  await withTeamSteps(ctx, organizationId);
  return automation;
}

/** What `followOns` says about `automation`, given all of its team's automations. */
export function followOnsAmong(team: Doc<"automations">[], automation: Doc<"automations">) {
  const following = team.flatMap((other) => {
    const follows = triggersOfKind(workingCopy(other), "finished").find(
      ({ trigger }) => trigger.automationId === automation._id,
    );
    return follows
      ? [
          {
            automationId: other._id,
            name: other.name,
            enabled: other.enabled,
            when: follows.trigger.when,
          },
        ]
      : [];
  });
  const setUp = new Set(
    following.flatMap(({ automationId }) => {
      const other = team.find((each) => each._id === automationId);
      return other ? [starterOf(other)] : [];
    }),
  );
  const working = workingCopyWithStarter(automation);
  const starterId = starterOf(working);
  // Made from a ready-made: the follow-ons made for it. Otherwise: those that suit its end.
  const fitting = starterId
    ? followOnsFor(starterId)
    : working.trigger.kind === "finished"
      ? []
      : followOnsByEnd(working.nodes, working.edges);
  const suggestions = fitting.map((starter) => starter.id).filter((id) => !setUp.has(id));
  return { following, suggestions };
}

export function workingCopyWithStarter(automation: Doc<"automations">) {
  return { ...workingCopy(automation), starterId: automation.starterId };
}
