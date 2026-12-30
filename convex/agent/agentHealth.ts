import { compose, DEFAULT_APP_NAME } from "@takewon/email";
import { v } from "convex/values";

import { internal } from "../_generated/api";
import type { Doc } from "../_generated/dataModel";
import {
  action,
  internalAction,
  internalMutation,
  internalQuery,
  query,
  type ActionCtx,
  type MutationCtx,
  type QueryCtx,
} from "../_generated/server";
import {
  type AgentCheck,
  type AgentHealthRow,
  FAILURES_BEFORE_ALERT,
  healthAddress,
  nextAgentHealth,
  pingAgent,
} from "../lib/agentHealth";
import { agentHealthStatusValidator } from "../tables/validators";
import { isOperator, operatorEmails, requireOperator } from "../lib/operator";
import { queueEmail } from "../lib/emailQueue";

// Checks the agent server every 5 minutes (convex/crons.ts) and keeps the answer for
// Platform Admin, Servers. After FAILURES_BEFORE_ALERT failed checks in a row the
// operator (OPERATOR_EMAILS) is emailed once; when it answers again they are told so.

const ADMIN_PATH = "/admin/servers";

const branding = () => ({ appName: process.env.EMAIL_FROM_NAME?.trim() || DEFAULT_APP_NAME });

/** Asks the agent server whether it answers, records the answer, and says why when it did not. */
async function checkAgent(ctx: ActionCtx): Promise<string | null> {
  const agentUrl = process.env.AGENT_URL?.trim() || null;
  const result: AgentCheck | null = agentUrl ? await pingAgent(agentUrl) : null;
  await ctx.runMutation(internal.agent.agentHealth.record, {
    address: agentUrl,
    ok: result ? result.ok : null,
    reason: result && !result.ok ? result.reason : null,
  });
  if (!result) return "AGENT_URL is not set on this backend.";
  return result.ok ? null : result.reason;
}

/** The check every 5 minutes (convex/crons.ts). */
export const check = internalAction({
  args: {},
  handler: async (ctx) => {
    await checkAgent(ctx);
  },
});

/**
 * Check Again, on Platform Admin, Servers. Counts like any other check. Returns null when the
 * agent answered, or why it did not, for the toast.
 */
export const checkNow = action({
  args: {},
  returns: v.union(v.null(), v.string()),
  handler: async (ctx) => {
    await requireOperator(ctx);
    return await checkAgent(ctx);
  },
});

export const record = internalMutation({
  args: {
    address: v.union(v.null(), v.string()),
    ok: v.union(v.null(), v.boolean()),
    reason: v.union(v.null(), v.string()),
  },
  handler: async (ctx, args) => {
    const existing = await ctx.db.query("agentHealth").first();
    const { row, alert } = nextAgentHealth(
      existing ? rowOf(existing) : null,
      args.address,
      checkOf(args),
      Date.now(),
    );
    if (existing) await ctx.db.replace(existing._id, row);
    else await ctx.db.insert("agentHealth", row);
    if (alert && row.address)
      await tellOperator(ctx, alert === "down" ? downEmail(row) : backEmail(row));
  },
});

function rowOf(doc: Doc<"agentHealth">): AgentHealthRow {
  return {
    address: doc.address,
    status: doc.status,
    checkedAt: doc.checkedAt,
    failures: doc.failures,
    reason: doc.reason,
    lastAnsweredAt: doc.lastAnsweredAt,
    downSince: doc.downSince,
    alertedAt: doc.alertedAt,
  };
}

function checkOf(args: { ok: boolean | null; reason: string | null }): AgentCheck | null {
  if (args.ok === null) return null;
  return args.ok ? { ok: true } : { ok: false, reason: args.reason ?? "" };
}

async function tellOperator(ctx: MutationCtx, message: ReturnType<typeof compose>) {
  for (const to of operatorEmails()) {
    await queueEmail(ctx, internal.team.email.send, { to, ...message });
  }
}

function downEmail(row: AgentHealthRow) {
  return compose(
    "The agent server can't be reached",
    {
      heading: "The agent server can't be reached",
      paragraphs: [
        `${FAILURES_BEFORE_ALERT} checks in a row could not reach ${healthAddress(row.address ?? "")}.`,
        `Reason: ${row.reason ?? "unknown"}`,
        "Steps that need the agent (Best Moments, Chapters, carousels, the Agent step) fail until it answers. Check AGENT_URL on this backend and that the agent server is running.",
      ],
      button: { label: "Open Servers", url: siteUrl(ADMIN_PATH) },
      reason: "You get this because you run this copy of the app.",
    },
    branding(),
  );
}

function backEmail(row: AgentHealthRow) {
  return compose(
    "The agent server answers again",
    {
      heading: "The agent server answers again",
      paragraphs: [`${healthAddress(row.address ?? "")} answered its last check.`],
      button: { label: "Open Servers", url: siteUrl(ADMIN_PATH) },
      reason: "You get this because you run this copy of the app.",
    },
    branding(),
  );
}

function siteUrl(path: string): string {
  return `${(process.env.SITE_URL ?? "").replace(/\/+$/, "")}${path}`;
}

const readValidator = v.union(
  v.null(),
  v.object({
    address: v.union(v.null(), v.string()),
    status: agentHealthStatusValidator,
    checkedAt: v.number(),
    failures: v.number(),
    reason: v.union(v.null(), v.string()),
    lastAnsweredAt: v.union(v.null(), v.number()),
    downSince: v.union(v.null(), v.number()),
    alerted: v.boolean(),
  }),
);

/** The last check, for the operator only (Platform Admin, Servers). */
export const read = query({
  args: {},
  returns: readValidator,
  handler: async (ctx) => {
    if (!(await isOperator(ctx))) return null;
    return await latest(ctx);
  },
});

/** The last check, for tests and the e2e run. */
export const latestCheck = internalQuery({
  args: {},
  returns: readValidator,
  handler: async (ctx) => await latest(ctx),
});

async function latest(ctx: QueryCtx) {
  const row = await ctx.db.query("agentHealth").first();
  if (!row) return null;
  return {
    address: row.address,
    status: row.status,
    checkedAt: row.checkedAt,
    failures: row.failures,
    reason: row.reason,
    lastAnsweredAt: row.lastAnsweredAt,
    downSince: row.downSince,
    alerted: row.alertedAt !== null,
  };
}
