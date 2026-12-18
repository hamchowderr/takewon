import {
  EMPTY_TEAM_AGENT,
  teamAgentProblem,
  tidyTeamAgent,
  type TeamAgentContent,
} from "@takewon/automation-core";
import { ConvexError } from "convex/values";
import type { Doc } from "../../_generated/dataModel";
import { type MutationCtx, type QueryCtx } from "../../_generated/server";
import { getCaller } from "../caller";

export async function teamAgentOf(ctx: QueryCtx | MutationCtx, organizationId: string) {
  return await ctx.db
    .query("teamAgents")
    .withIndex("by_organization", (q) => q.eq("organizationId", organizationId))
    .first();
}

export async function versionOf(
  ctx: QueryCtx | MutationCtx,
  organizationId: string,
  number: number,
) {
  return await ctx.db
    .query("teamAgentVersions")
    .withIndex("by_organization_number", (q) =>
      q.eq("organizationId", organizationId).eq("number", number),
    )
    .first();
}

/** Where editing starts: the draft, else the published version, else the house rules. */
export async function editedContent(ctx: QueryCtx | MutationCtx, organizationId: string) {
  const row = await teamAgentOf(ctx, organizationId);
  if (row?.draft) return { row, content: row.draft };
  const published = await publishedTeamAgent(ctx, organizationId);
  if (published) return { row, content: published.content };
  const settings = await ctx.db
    .query("teamSettings")
    .withIndex("by_organization", (q) => q.eq("organizationId", organizationId))
    .first();
  return {
    row,
    content: { ...EMPTY_TEAM_AGENT, instructions: settings?.agent?.houseRules ?? "" },
  };
}

export function checked(content: TeamAgentContent): TeamAgentContent {
  const tidy = tidyTeamAgent(content);
  const problem = teamAgentProblem(tidy);
  if (problem) throw new ConvexError({ code: "invalid_input", message: problem });
  return tidy;
}

/** Keeps `content` as the team's draft. */
export async function writeDraft(
  ctx: MutationCtx,
  organizationId: string,
  userId: string,
  content: TeamAgentContent,
) {
  const row = await teamAgentOf(ctx, organizationId);
  const fields = { draft: checked(content), draftBy: userId, draftAt: Date.now() };
  if (row) await ctx.db.patch(row._id, fields);
  else await ctx.db.insert("teamAgents", { organizationId, latest: 0, ...fields });
}

export function versionSummary(version: Doc<"teamAgentVersions">) {
  return {
    number: version.number,
    note: version.note ?? null,
    byName: version.byName,
    at: version.at,
    skills: version.content.skills.length,
  };
}

export async function callerName(ctx: QueryCtx | MutationCtx) {
  const caller = await getCaller(ctx);
  return caller?.name || caller?.email || "Someone on the team";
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
