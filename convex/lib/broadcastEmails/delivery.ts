import { failureText, sendBatch, withUnsubscribe, type EmailMessage } from "@takewon/email";
import { v, type ObjectType } from "convex/values";
import { internal } from "../../_generated/api";
import type { Id } from "../../_generated/dataModel";
import { type ActionCtx, type MutationCtx } from "../../_generated/server";
import { apiBase, loadSending } from "../emailSending/sending";
import { newsToken, newsUrl } from "../newsToken";
import { type Draft, compose } from "./draft";

type Outcome = { id: Id<"broadcastDeliveries">; ok: boolean; detail?: string; messageId?: string };

async function settle(ctx: ActionCtx, outcomes: Outcome[]) {
  await ctx.runMutation(internal.team.broadcasts.record, { outcomes });
}

export async function finish(ctx: MutationCtx, broadcastId: Id<"broadcasts">) {
  const broadcast = await ctx.db.get(broadcastId);
  if (!broadcast || broadcast.status !== "sending") return;
  const failedAll = broadcast.sent === 0 && broadcast.failed > 0;
  await ctx.db.patch(broadcastId, {
    status: failedAll ? "failed" : "sent",
    finishedAt: Date.now(),
    ...(failedAll ? { problem: "None of the emails went out. See why below." } : {}),
  });
}

export const sendOneArgs = { broadcastId: v.id("broadcasts"), batch: v.number() };

export async function sendBroadcastBatch(ctx: ActionCtx, args: ObjectType<typeof sendOneArgs>) {
  const claimed = await ctx.runMutation(internal.team.broadcasts.claim, args);
  if (!claimed || claimed.rows.length === 0) return null;
  const sending = await loadSending(ctx);
  if (!sending) {
    await settle(
      ctx,
      claimed.rows.map((row) => ({ id: row.id, ok: false, detail: "Email isn't set up." })),
    );
    return null;
  }
  const base = compose(claimed.draft as Draft, sending.fromName);
  const messages: EmailMessage[] = [];
  for (const row of claimed.rows) {
    const token = await newsToken({
      purpose: "unsubscribe",
      email: row.email,
      broadcastId: args.broadcastId,
    });
    messages.push({ to: row.email, ...withUnsubscribe(base, newsUrl("unsubscribe", token)) });
  }
  const result = await sendBatch(
    sending.apiKey,
    { email: sending.fromEmail, name: sending.fromName },
    messages,
    { timeoutMs: 60_000, baseUrl: apiBase() },
  );
  if (!result.ok) {
    const detail = failureText(result.reason, result.detail);
    console.error(`Broadcast batch ${args.batch} was not sent: ${detail}`);
    await settle(
      ctx,
      claimed.rows.map((row) => ({ id: row.id, ok: false, detail })),
    );
    return null;
  }
  await settle(
    ctx,
    claimed.rows.map((row, index) => {
      const outcome = result.results[index];
      return outcome.ok
        ? { id: row.id, ok: true, ...(outcome.messageId ? { messageId: outcome.messageId } : {}) }
        : { id: row.id, ok: false, detail: outcome.detail };
    }),
  );
  return null;
}
