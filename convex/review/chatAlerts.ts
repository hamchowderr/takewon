import { ConvexError, v } from "convex/values";
import { components, internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import {
  internalAction,
  internalMutation,
  internalQuery,
  query,
  type QueryCtx,
} from "../_generated/server";
import { agentToolAskOf } from "../lib/agentStep";
import { isMember } from "../lib/teamAuthz";
import { isFor } from "../lib/alerts";
import { type ChatAlert, type ChatTarget, SENDERS, senderFor, wordAlert } from "../lib/chatAlerts";
import { alertHref, preferenceOf, wants, type ChatApp } from "../lib/notifications";
import { repliedTo } from "../lib/discordApi";

import { editsFrom, readReply } from "../lib/chatAlerts/toolAnswers";
import { decideApproval } from "../lib/runFinish";

// Alerts in chat apps (Telegram, Slack, Discord, Teams): who gets one where, sending it,
// approving from a button, and changing the messages once an approval is decided. How
// each app sends is in convex/lib/chatAlerts/<app>.ts.

const chatApp = v.union(
  v.literal("telegram"),
  v.literal("slack"),
  v.literal("discord"),
  v.literal("teams"),
);

/** The dashboard's own address for a path, as links in chat apps need it whole. */
export function siteUrl(path: string): string {
  return `${(process.env.SITE_URL ?? "").replace(/\/+$/, "")}${path}`;
}

/** What the agent asks to do, when an approval alert is about a tool it wants to use. */
async function toolAskOf(ctx: QueryCtx, alert: Doc<"alerts">) {
  if (alert.kind !== "approval_waiting" || !alert.runStepId) return null;
  const step = await ctx.db.get(alert.runStepId);
  const run = step ? await ctx.db.get(step.runId) : null;
  return step && run ? agentToolAskOf(step, run) : null;
}

/** An alert worded for chat apps, and where each app should send it. */
export const plan = internalQuery({
  args: { alertId: v.id("alerts") },
  handler: async (
    ctx,
    args,
  ): Promise<{ alert: ChatAlert; sends: { app: ChatApp; targets: ChatTarget[] }[] } | null> => {
    const alert = await ctx.db.get(args.alertId);
    if (!alert) return null;
    if (SENDERS.length === 0) return null;
    const team = await ctx.runQuery(components.betterAuth.members.contactsFor, {
      organizationId: alert.organizationId,
    });
    const wanting = new Map<ChatApp, string[]>();
    for (const member of team.members) {
      if (!isFor(alert, member.userId)) continue;
      const preference = await preferenceOf(ctx, alert.organizationId, member.userId);
      for (const sender of SENDERS) {
        if (!wants(preference, alert.kind, sender.app)) continue;
        wanting.set(sender.app, [...(wanting.get(sender.app) ?? []), member.userId]);
      }
    }
    const sends: { app: ChatApp; targets: ChatTarget[] }[] = [];
    for (const sender of SENDERS) {
      const userIds = wanting.get(sender.app) ?? [];
      if (userIds.length === 0) continue;
      const targets = await sender.targets(ctx, alert.organizationId, userIds);
      if (targets.length > 0) sends.push({ app: sender.app, targets });
    }
    return {
      alert: wordAlert(alert, siteUrl(alertHref(alert)), await toolAskOf(ctx, alert)),
      sends,
    };
  },
});

/**
 * Sends an alert to every chat app that should have it. Booked by `notify`. One app
 * failing never stops the others, and nothing here touches what raised the alert.
 */
export const deliver = internalAction({
  args: { alertId: v.id("alerts") },
  handler: async (ctx, args) => {
    const planned = await ctx.runQuery(internal.review.chatAlerts.plan, { alertId: args.alertId });
    if (!planned) return;
    for (const { app, targets } of planned.sends) {
      const sender = senderFor(app);
      if (!sender) continue;
      for (const target of targets) {
        let sent = null;
        try {
          sent = await sender.send(ctx, planned.alert, target);
        } catch (error) {
          console.warn(`Could not send a ${app} alert`, error);
        }
        if (!sent) continue;
        await ctx.runMutation(internal.review.chatAlerts.record, {
          organizationId: planned.alert.organizationId,
          alertId: args.alertId,
          runStepId: planned.alert.runStepId,
          ...(planned.alert.runId ? { runId: planned.alert.runId } : {}),
          app,
          userId: target.userId,
          ref: sent.ref,
          text: sent.text,
          ...(sent.thread ? { thread: sent.thread } : {}),
        });
      }
    }
  },
});

/**
 * The run a chat-app thread is about, when the thread is under one of our alert messages
 * (a run finished, failed, or waits for approval). The agent asks this when it is tagged
 * in a reply there, so "which files did this make?" knows which run. Null when the thread
 * is not under an alert about a run, or the caller is not on that team.
 */
export const threadRun = query({
  args: { app: chatApp, thread: v.string() },
  handler: async (ctx, args) => {
    const message = await ctx.db
      .query("chatAlertMessages")
      .withIndex("by_app_thread", (q) => q.eq("app", args.app).eq("thread", args.thread))
      .first();
    if (!message?.runId) return null;
    if (!(await isMember(ctx, message.organizationId))) return null;
    const run = await ctx.db.get(message.runId);
    if (!run || run.organizationId !== message.organizationId) return null;
    const kept = keptTitle(message.text);
    return {
      runId: run._id,
      automationId: run.automationId,
      automation: run.automationName,
      status: run.status,
      startedAt: run._creationTime,
      finishedAt: run.finishedAt ?? null,
      said: kept,
    };
  },
});

/** The first line of the alert as it was sent, when the app kept it as JSON with a title. */
function keptTitle(text: string): string | null {
  try {
    const kept = JSON.parse(text) as { title?: unknown };
    return typeof kept.title === "string" ? kept.title : null;
  } catch {
    return null;
  }
}

export const record = internalMutation({
  args: {
    organizationId: v.string(),
    alertId: v.id("alerts"),
    runStepId: v.optional(v.id("runSteps")),
    runId: v.optional(v.id("runs")),
    app: chatApp,
    userId: v.optional(v.string()),
    ref: v.string(),
    text: v.string(),
    thread: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    // Decided while it was being sent: say so on this message straight away.
    const step = args.runStepId ? await ctx.db.get(args.runStepId) : null;
    const id = await ctx.db.insert("chatAlertMessages", args);
    if (step && step.status !== "waiting_approval" && args.runStepId) {
      await ctx.scheduler.runAfter(0, internal.review.chatAlerts.settle, {
        runStepId: args.runStepId,
      });
    }
    return id;
  },
});

type ToolAsk = NonNullable<ReturnType<typeof agentToolAskOf>>;
type ChatDecision =
  | { ok: true; approved: boolean; reason: string | undefined; edits: Record<string, unknown> }
  | { ok: false; message: string };

/**
 * What the person decided from the chat app: the button, and for a tool the agent asks
 * about, their written reply or the settings typed in the form.
 */
function chatDecision(
  ask: ToolAsk | null,
  args: {
    decision: "approve" | "send_back";
    reason?: string;
    values?: Record<string, string>;
    reply?: string;
  },
): ChatDecision {
  const approved = args.decision === "approve";
  const reason = args.reason?.trim() || undefined;
  if (ask && args.reply !== undefined) {
    const read = readReply(ask, args.reply);
    if (!read.ok) return { ok: false, message: read.problem };
    return read.value.approved
      ? { ok: true, approved: true, reason: undefined, edits: read.value.edits }
      : { ok: true, approved: false, reason: read.value.reason, edits: {} };
  }
  if (ask && approved && args.values) {
    const read = editsFrom(ask, args.values);
    if (!read.ok) return { ok: false, message: `Nothing was decided: ${read.problem}` };
    return { ok: true, approved, reason, edits: read.value };
  }
  return { ok: true, approved, reason, edits: {} };
}

/** The words of a refusal from deciding, for the person. */
function refusalText(error: { data: unknown }): string {
  const data = error.data as { message?: string } | string;
  return typeof data === "string" ? data : (data.message ?? "That did not work.");
}

/** What to tell the person once it is decided. */
function decidedText(toolAsk: boolean, approved: boolean, edits: Record<string, unknown>): string {
  if (!toolAsk) return approved ? "Approved." : "Sent back.";
  if (!approved) return "Declined.";
  return Object.keys(edits).length ? "Approved with your changes." : "Approved.";
}

/**
 * Approves or sends back an approval from a button in a chat app. Each app's webhook
 * finds which member pressed it (their linked account) and calls this. The same rules as
 * the run page apply: the reviewers it names, or a team owner or admin, may decide.
 * For a tool the agent asks about, the app may also send why not (`reason`), settings
 * typed in its form (`values`), or a written reply to read instead of a button (`reply`).
 * Returns what to tell the person.
 */
export const decideFromChat = internalMutation({
  args: {
    runStepId: v.id("runSteps"),
    userId: v.string(),
    decision: v.union(v.literal("approve"), v.literal("send_back")),
    app: chatApp,
    reason: v.optional(v.string()),
    values: v.optional(v.record(v.string(), v.string())),
    reply: v.optional(v.string()),
  },
  handler: async (ctx, args): Promise<{ ok: boolean; message: string }> => {
    const step = await ctx.db.get(args.runStepId);
    if (!step) return { ok: false, message: "This approval no longer exists." };
    const team = await ctx.runQuery(components.betterAuth.members.contactsFor, {
      organizationId: step.organizationId,
    });
    if (!team.members.some((member) => member.userId === args.userId)) {
      return { ok: false, message: "You are no longer on this team." };
    }
    if (step.status !== "waiting_approval") {
      return { ok: false, message: "Someone has already decided this." };
    }
    const run = step.agentPause ? await ctx.db.get(step.runId) : null;
    const ask = run ? agentToolAskOf(step, run) : null;
    const decided = chatDecision(ask, args);
    if (!decided.ok) return decided;
    const { approved, reason, edits } = decided;
    try {
      await decideApproval(ctx, step, approved, args.userId, approved ? undefined : reason, edits);
    } catch (error) {
      if (error instanceof ConvexError) return { ok: false, message: refusalText(error) };
      throw error;
    }
    return { ok: true, message: decidedText(ask !== null, approved, edits) };
  },
});

/**
 * A reply in Discord or Telegram to an alert about a tool the agent wants to use: "No"
 * and why, or settings to change. The alert is found by the message replied to, and the
 * writer by the account they linked on its team. `handled` is false for a reply to
 * anything else, which the agent then answers as usual.
 */
export const replyFromChat = internalMutation({
  args: {
    app: v.union(v.literal("discord"), v.literal("telegram")),
    ref: v.string(),
    platformUserId: v.string(),
    text: v.string(),
  },
  handler: async (ctx, args): Promise<{ handled: boolean; message: string | null }> => {
    const sent = await ctx.db
      .query("chatAlertMessages")
      .withIndex("by_app_ref", (q) => q.eq("app", args.app).eq("ref", args.ref))
      .first();
    const step = sent?.runStepId ? await ctx.db.get(sent.runStepId) : null;
    // Only tool asks take written answers; a reply to anything else is for the agent.
    if (!sent || !step || (!step.agentPause && !step.toolDecided)) {
      return { handled: false, message: null };
    }
    const link =
      args.app === "discord"
        ? await ctx.db
            .query("discordPeople")
            .withIndex("by_discord_user", (q) =>
              q.eq("discordUserId", args.platformUserId).eq("organizationId", step.organizationId),
            )
            .unique()
        : await ctx.db
            .query("telegramPeople")
            .withIndex("by_telegram_user", (q) =>
              q.eq("telegramUserId", args.platformUserId).eq("organizationId", step.organizationId),
            )
            .unique();
    if (!link) {
      return {
        handled: true,
        message: `Nothing was decided: your ${args.app === "discord" ? "Discord" : "Telegram"} is not linked to this team. Link it in Settings first.`,
      };
    }
    const answer: { ok: boolean; message: string } = await ctx.runMutation(
      internal.review.chatAlerts.decideFromChat,
      {
        runStepId: step._id,
        userId: link.userId,
        decision: "approve",
        app: args.app,
        reply: args.text,
      },
    );
    return { handled: true, message: answer.message };
  },
});

/** Whether any alert about a tool the agent asks to use still waits in this Discord chat. */
export const asksWaitingIn = internalQuery({
  args: { channel: v.string() },
  handler: async (ctx, args) => {
    const sent = await ctx.db
      .query("chatAlertMessages")
      .withIndex("by_app_ref", (q) =>
        q.eq("app", "discord").gte("ref", `${args.channel}:`).lt("ref", `${args.channel};`),
      )
      .order("desc")
      .take(20);
    for (const message of sent) {
      if (message.settledAt !== undefined || !message.runStepId) continue;
      const step = await ctx.db.get(message.runStepId);
      if (step?.agentPause && step.status === "waiting_approval") return true;
    }
    return false;
  },
});

/**
 * A message someone wrote to the bot in Discord. Messages Discord delivers over the
 * Gateway don't say what they reply to, so when a tool ask waits in that chat, Discord is
 * asked; a reply to the ask then answers it.
 */
export const replyFromDiscord = internalAction({
  args: { channel: v.string(), message: v.string(), discordUserId: v.string(), text: v.string() },
  handler: async (ctx, args): Promise<{ handled: boolean; message: string | null }> => {
    const waiting = await ctx.runQuery(internal.review.chatAlerts.asksWaitingIn, {
      channel: args.channel,
    });
    if (!waiting) return { handled: false, message: null };
    const replied = await repliedTo(args.channel, args.message);
    if (!replied) return { handled: false, message: null };
    return await ctx.runMutation(internal.review.chatAlerts.replyFromChat, {
      app: "discord",
      ref: `${args.channel}:${replied}`,
      platformUserId: args.discordUserId,
      text: args.text,
    });
  },
});

/** The messages sent about an approval that still show their buttons, and how it ended. */
export const toSettle = internalQuery({
  args: { runStepId: v.id("runSteps") },
  handler: async (ctx, args) => {
    const step = await ctx.db.get(args.runStepId);
    if (!step || step.status === "waiting_approval") return null;
    const messages = (
      await ctx.db
        .query("chatAlertMessages")
        .withIndex("by_runStep", (q) => q.eq("runStepId", args.runStepId))
        .take(100)
    ).filter((message) => message.settledAt === undefined);
    if (messages.length === 0) return null;
    let by = step.decidedByClient ? `${step.decidedByClient} (client)` : null;
    if (step.decidedBy) {
      const team = await ctx.runQuery(components.betterAuth.members.contactsFor, {
        organizationId: step.organizationId,
      });
      by = team.members.find((member) => member.userId === step.decidedBy)?.name ?? null;
    }
    // A tool the agent asked about is approved or turned down; the run goes on either way.
    const agent = step.toolDecided;
    const approved = agent ? agent === "approved" : step.status === "done";
    const no = agent ? "Declined" : "Sent back";
    const outcome = step.decidedAutomatically
      ? `${approved ? "Approved" : no} by itself: nobody decided in time.`
      : `${approved ? "Approved" : no}${by ? ` by ${by}` : ""}.`;
    return {
      outcome,
      messages: messages.map((message) => ({
        _id: message._id,
        app: message.app,
        ref: message.ref,
        text: message.text,
      })),
    };
  },
});

/**
 * Once an approval is decided, from the dashboard or any app, changes every chat message
 * about it to say how it ended, without its buttons. Booked by `decideApproval`.
 */
export const settle = internalAction({
  args: { runStepId: v.id("runSteps") },
  handler: async (ctx, args) => {
    const found = await ctx.runQuery(internal.review.chatAlerts.toSettle, {
      runStepId: args.runStepId,
    });
    if (!found) return;
    const done: Id<"chatAlertMessages">[] = [];
    for (const message of found.messages) {
      const sender = senderFor(message.app);
      try {
        await sender?.settle?.(ctx, { ref: message.ref, text: message.text }, found.outcome);
      } catch (error) {
        console.warn(`Could not change a ${message.app} alert`, error);
      }
      done.push(message._id);
    }
    await ctx.runMutation(internal.review.chatAlerts.markSettled, { ids: done });
  },
});

export const markSettled = internalMutation({
  args: { ids: v.array(v.id("chatAlertMessages")) },
  handler: async (ctx, args) => {
    const now = Date.now();
    for (const id of args.ids) await ctx.db.patch(id, { settledAt: now });
  },
});
