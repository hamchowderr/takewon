import { PUBLIC_KEYS, verifyRefundList } from "@takewon/license";
import { v } from "convex/values";

import { internal } from "../_generated/api";
import { internalAction, internalMutation, internalQuery } from "../_generated/server";
import { DEFAULT_LICENCE_SERVICE_URL } from "../licence/freeKey";
import { gatesOn } from "../lib/plan";

/**
 * Once a day a copy that uses a licence key reads the refund list from takewon's licence
 * service (TAKEWON_LICENSE_SERVICE_URL, GET /licence/revocations): the ids of keys whose
 * payment was refunded or disputed, signed like a key. A key on the list runs as Community
 * (convex/lib/plan.ts). A list that fails to load, fails its signature or is older than
 * the one kept changes nothing, so a copy never needs the network to keep working.
 * TAKEWON_LICENSE_ONLINE_CHECKS=off turns the request off.
 */

/** Whether this copy may ask the licence service for the refund list. */
export function onlineChecksOn(): boolean {
  return process.env.TAKEWON_LICENSE_ONLINE_CHECKS?.trim().toLowerCase() !== "off";
}

/** Whether a licence key is in use here, pasted in the app or set as TAKEWON_LICENSE_KEY. */
export const keyInUse = internalQuery({
  args: {},
  returns: v.boolean(),
  handler: async (ctx) =>
    Boolean(process.env.TAKEWON_LICENSE_KEY?.trim()) ||
    (await ctx.db.query("licenceKey").first()) !== null,
});

/** Keeps a checked list when it is newer than the one kept. Returns whether it was kept. */
export const keep = internalMutation({
  args: { list: v.string(), iat: v.number() },
  returns: v.boolean(),
  handler: async (ctx, args) => {
    const kept = await ctx.db.query("licenceRefundList").first();
    if (kept && kept.iat >= args.iat) return false;
    const row = { ...args, fetchedAt: Date.now() };
    if (kept) await ctx.db.replace(kept._id, row);
    else await ctx.db.insert("licenceRefundList", row);
    return true;
  },
});

export type RefundCheck = "off" | "no_key" | "kept" | "unchanged" | "failed";

/** Reads the refund list from the licence service and keeps it when it checks out. */
export const check = internalAction({
  args: {},
  handler: async (ctx): Promise<RefundCheck> => {
    if (!onlineChecksOn() || !gatesOn()) return "off";
    if (!(await ctx.runQuery(internal.team.refundList.keyInUse, {}))) return "no_key";
    const service = (
      process.env.TAKEWON_LICENSE_SERVICE_URL?.trim() || DEFAULT_LICENCE_SERVICE_URL
    ).replace(/\/+$/, "");
    let text: string;
    try {
      const answer = await fetch(`${service}/licence/revocations`, {
        signal: AbortSignal.timeout(15_000),
      });
      if (!answer.ok) return "failed";
      text = (await answer.text()).trim();
    } catch {
      return "failed";
    }
    const checked = verifyRefundList(text, PUBLIC_KEYS);
    if (!checked.ok) return "failed";
    const kept = await ctx.runMutation(internal.team.refundList.keep, {
      list: text,
      iat: checked.iat,
    });
    return kept ? "kept" : "unchanged";
  },
});
