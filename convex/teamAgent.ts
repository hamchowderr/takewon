import {
  EMPTY_TEAM_AGENT,
  MAX_VERSION_NOTE_CHARS,
  sameTeamAgent,
  teamAgentProblem,
  tidyTeamAgent,
  type TeamAgentContent,
} from "@takewon/automation-core";
import { ConvexError, v } from "convex/values";
import type { Doc } from "./_generated/dataModel";
import { mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { MANAGER_ROLES, requireMember } from "./lib/authz";
import { getCaller } from "./lib/caller";
import { teamAgentContentValidator } from "./schema";

/**
 * A team's own agent (Settings > Agent > Instructions And Skills): its instructions and
 * skills, edited as a draft and published as numbered versions, with every version kept
 * so it can be put back. Members read it; owners and admins change it. The agent uses
 * only the published version (teamSettings.agentBrief).
 */

/** How many earlier versions the settings page lists. */
const HISTORY = 50;

async function teamAgentOf(ctx: QueryCtx | MutationCtx, organizationId: string) {
  return await ctx.db
    .query("teamAgents")
    .withIndex("by_organization", (q) => q.eq("organizationId", organizationId))
    .first();
}

async function versionOf(ctx: QueryCtx | MutationCtx, organizationId: string, number: number) {
  return await ctx.db
    .query("teamAgentVersions")
    .withIndex("by_organization_number", (q) =>
      q.eq("organizationId", organizationId).eq("number", number),
    )
    .first();
}

/** The published version's content, or null before the first publish. */
export async function publishedTeamAgent(
  ctx: QueryCtx | MutationCtx,
  organizationId: string,
): Promise<{ number: number; content: TeamAgentContent } | null> {
  const row = await teamAgentOf(ctx, organizationId);
  if (row?.published === undefined) return null;
  const version = await versionOf(ctx, organizationId, row.published);
  return version ? { number: version.number, content: version.content } : null;
}

function checked(content: TeamAgentContent): TeamAgentContent {
  const tidy = tidyTeamAgent(content);
  const problem = teamAgentProblem(tidy);
  if (problem) throw new ConvexError({ code: "invalid_input", message: problem });
  return tidy;
}

function versionSummary(version: Doc<"teamAgentVersions">) {
  return {
    number: version.number,
    note: version.note ?? null,
    byName: version.byName,
    at: version.at,
    skills: version.content.skills.length,
  };
}

/** What the settings page shows: the draft or what is published, and the history. */
export const get = query({
  args: { organizationId: v.string() },
  handler: async (ctx, args) => {
    const { role } = await requireMember(ctx, args.organizationId);
    const row = await teamAgentOf(ctx, args.organizationId);
    const published = await publishedTeamAgent(ctx, args.organizationId);
    // Before the first publish, a team's house rules from Setup are where it starts.
    const settings = published
      ? null
      : await ctx.db
          .query("teamSettings")
          .withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId))
          .first();
    const startingPoint: TeamAgentContent = published?.content ?? {
      ...EMPTY_TEAM_AGENT,
      instructions: settings?.agent?.houseRules ?? "",
    };
    const versions = await ctx.db
      .query("teamAgentVersions")
      .withIndex("by_organization_number", (q) => q.eq("organizationId", args.organizationId))
      .order("desc")
      .take(HISTORY);
    return {
      canEdit: MANAGER_ROLES.includes(role),
      published: published?.number ?? null,
      // What is being edited: the draft when there is one, else what the agent uses now.
      content: row?.draft ?? startingPoint,
      hasDraft: row?.draft !== undefined,
      draftAt: row?.draftAt ?? null,
      versions: versions.map(versionSummary),
    };
  },
});

/** One earlier version in full, to look at before putting it back. */
export const version = query({
  args: { organizationId: v.string(), number: v.number() },
  handler: async (ctx, args) => {
    await requireMember(ctx, args.organizationId);
    const found = await versionOf(ctx, args.organizationId, args.number);
    return found ? { ...versionSummary(found), content: found.content } : null;
  },
});

/** Keeps the changes as a draft. The agent goes on using the published version. */
export const saveDraft = mutation({
  args: { organizationId: v.string(), content: teamAgentContentValidator },
  handler: async (ctx, args) => {
    const { userId } = await requireMember(ctx, args.organizationId, MANAGER_ROLES);
    const content = checked(args.content);
    const row = await teamAgentOf(ctx, args.organizationId);
    const fields = { draft: content, draftBy: userId, draftAt: Date.now() };
    if (row) await ctx.db.patch(row._id, fields);
    else
      await ctx.db.insert("teamAgents", {
        organizationId: args.organizationId,
        latest: 0,
        ...fields,
      });
  },
});

/** Throws the draft away, back to what is published. */
export const discardDraft = mutation({
  args: { organizationId: v.string() },
  handler: async (ctx, args) => {
    await requireMember(ctx, args.organizationId, MANAGER_ROLES);
    const row = await teamAgentOf(ctx, args.organizationId);
    if (row?.draft) {
      await ctx.db.patch(row._id, { draft: undefined, draftBy: undefined, draftAt: undefined });
    }
  },
});

/**
 * Publishes the draft as the next version, which the agent uses from its next message.
 * Refused when nothing changed since the published version.
 */
export const publish = mutation({
  args: { organizationId: v.string(), note: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const { userId } = await requireMember(ctx, args.organizationId, MANAGER_ROLES);
    const row = await teamAgentOf(ctx, args.organizationId);
    if (!row?.draft) {
      throw new ConvexError({ code: "invalid_input", message: "There are no changes to publish." });
    }
    const content = checked(row.draft);
    const published = await publishedTeamAgent(ctx, args.organizationId);
    if (published && sameTeamAgent(published.content, content)) {
      throw new ConvexError({
        code: "invalid_input",
        message: "This is the same as the published version.",
      });
    }
    const note = args.note?.trim().slice(0, MAX_VERSION_NOTE_CHARS) || undefined;
    const caller = await getCaller(ctx);
    const number = row.latest + 1;
    await ctx.db.insert("teamAgentVersions", {
      organizationId: args.organizationId,
      number,
      content,
      note,
      by: userId,
      byName: caller?.name || caller?.email || "Someone on the team",
      at: Date.now(),
    });
    await ctx.db.patch(row._id, {
      latest: number,
      published: number,
      draft: undefined,
      draftBy: undefined,
      draftAt: undefined,
    });
    return number;
  },
});

/**
 * Puts an earlier version back into the draft, to look over and publish. Nothing changes
 * for the agent until it is published, and the history keeps every version.
 */
export const restore = mutation({
  args: { organizationId: v.string(), number: v.number() },
  handler: async (ctx, args) => {
    const { userId } = await requireMember(ctx, args.organizationId, MANAGER_ROLES);
    const found = await versionOf(ctx, args.organizationId, args.number);
    if (!found) throw new ConvexError({ code: "not_found", message: "That version is not there." });
    const row = await teamAgentOf(ctx, args.organizationId);
    const fields = { draft: found.content, draftBy: userId, draftAt: Date.now() };
    if (row) await ctx.db.patch(row._id, fields);
    else
      await ctx.db.insert("teamAgents", {
        organizationId: args.organizationId,
        latest: 0,
        ...fields,
      });
  },
});
