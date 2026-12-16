import { components } from "../../_generated/api";
import { type MutationCtx } from "../../_generated/server";
import { stepLogOf, support } from "../support";
import { isSupportCategory, type SupportVia } from "../supportCategories";
import { HELP_PATH, spend, tellOperator } from "./common";

/** The person asking, as a request needs them. */
type Asker = { _id: string; name: string; email: string };

/**
 * Opens a request for someone on a team. Keeps the team, the page they were on and the
 * team's latest runs with it, so support doesn't have to ask. Used by the Get Help form,
 * by the assistant in chat (as the person) and by AI apps over MCP.
 */
export async function openRequest(
  ctx: MutationCtx,
  asker: Asker,
  args: {
    organizationId: string;
    subject: string;
    body: string;
    category?: string;
    via?: SupportVia;
    page?: string;
    browser?: string;
    /** A problem report: keeps the latest failed run's id and step log. */
    problem?: boolean;
  },
) {
  await spend(ctx, asker._id);
  const teams = await ctx.runQuery(components.betterAuth.members.teamsFor, {
    userId: asker._id,
  });
  const team = teams.find((each) => each.id === args.organizationId);
  const latest = await ctx.db
    .query("runs")
    .withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId))
    .order("desc")
    .first();
  const failed = await ctx.db
    .query("runs")
    .withIndex("by_organization_and_status", (q) =>
      q.eq("organizationId", args.organizationId).eq("status", "failed"),
    )
    .order("desc")
    .first();
  const context: Record<string, string> = {};
  if (team) context.team = team.name;
  if (args.page) context.page = args.page.slice(0, 300);
  if (args.browser) context.browser = args.browser.slice(0, 300);
  // Support can't open a team's runs, so the facts that matter travel with the request.
  if (latest) {
    context.latestRun = `${latest.automationName}: ${latest.status} (${latest._id})`;
  }
  if (failed) {
    context.latestFailedRun = `${failed.automationName} (${failed._id})${failed.error ? `: ${failed.error.slice(0, 300)}` : ""}`;
    if (args.problem) {
      context.failedRunId = failed._id;
      context.stepLog = await stepLogOf(ctx, failed);
    }
  }

  const opened = await support.open(ctx, {
    requester: { id: asker._id, name: asker.name || asker.email, email: asker.email },
    scope: args.organizationId,
    subject: args.subject,
    body: args.body,
    // Anything not on the list (an older screen, a guess) is filed as "Something else".
    category: isSupportCategory(args.category) ? args.category : "other",
    ...(args.via ? { via: args.via } : {}),
    context,
  });
  const ticket = (await support.get(ctx, opened.ticketId))!.ticket;
  await tellOperator(ctx, { kind: "new", ticket, from: ticket.requesterName, body: args.body });
  return {
    ticketId: opened.ticketId,
    number: opened.number,
    address: `${HELP_PATH}?ticket=${opened.ticketId}`,
  };
}
