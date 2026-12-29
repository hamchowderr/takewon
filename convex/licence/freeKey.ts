import { ConvexError, v } from "convex/values";

import { internal } from "../_generated/api";
import {
  action,
  internalMutation,
  internalQuery,
  mutation,
  type MutationCtx,
  query,
  type QueryCtx,
} from "../_generated/server";
import { getCaller } from "../lib/caller";
import { getEdition } from "../lib/edition";
import { keyPlan } from "../lib/plan";
import { ownsCopy } from "./licence";

/**
 * The free Registered key, offered the way n8n offers its free key: a window after the
 * owner sets up the copy, with their email filled in, and an Unlock line on Plan & Usage.
 * Sending asks takewon's licence service (TAKEWON_LICENSE_SERVICE_URL), which emails the
 * key with an Activate Licence Key button back to this copy (SITE_URL).
 */

/** takewon's licence service, where every copy asks for its free key. */
export const DEFAULT_LICENCE_SERVICE_URL = "https://license.takewon.com";

async function offerRow(ctx: QueryCtx | MutationCtx) {
  return await ctx.db.query("freeKeyOffer").first();
}

/**
 * The offer for the person signed in, or null when there is none: hosted copies, people
 * who don't run the copy, and copies that already have a key never see it.
 */
export const offer = query({
  args: {},
  handler: async (ctx) => {
    if (getEdition() === "hosted") return null;
    const caller = await getCaller(ctx);
    if (!caller || !(await ownsCopy(ctx, caller))) return null;
    if ((await keyPlan(ctx)).keySource) return null;
    const row = await offerRow(ctx);
    return {
      email: caller.email,
      // The window opens by itself until it is skipped or a key is asked for.
      prompt: !row?.skippedAt && !row?.sentAt,
      sentTo: row?.sentTo ?? null,
    };
  },
});

async function requireOffer(ctx: QueryCtx | MutationCtx) {
  const caller = await getCaller(ctx);
  if (!caller) throw new ConvexError({ code: "unauthenticated", message: "Sign in first." });
  if (getEdition() === "hosted" || !(await ownsCopy(ctx, caller))) {
    throw new ConvexError({
      code: "forbidden",
      message: "Only the person who runs this copy of takewon can ask for its licence key.",
    });
  }
}

/** Skip: the window doesn't open by itself again. The Unlock line stays. */
export const skip = mutation({
  args: {},
  handler: async (ctx) => {
    await requireOffer(ctx);
    const row = await offerRow(ctx);
    if (row) await ctx.db.patch(row._id, { skippedAt: Date.now() });
    else await ctx.db.insert("freeKeyOffer", { copyId: newCopyId(), skippedAt: Date.now() });
  },
});

function newCopyId(): string {
  return `copy_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`;
}

export const prepare = internalQuery({
  args: {},
  handler: async (ctx) => {
    await requireOffer(ctx);
    return (await offerRow(ctx))?.copyId ?? null;
  },
});

/**
 * Keeps the copy's id, and a send or a skip. `skipped` is also how a test backend keeps the
 * window from opening over every browser test (e2e/global-setup.ts).
 */
export const remember = internalMutation({
  args: { copyId: v.string(), sentTo: v.optional(v.string()), skipped: v.optional(v.boolean()) },
  handler: async (ctx, args) => {
    const row = await offerRow(ctx);
    const sent = {
      ...(args.sentTo ? { sentAt: Date.now(), sentTo: args.sentTo } : {}),
      ...(args.skipped ? { skippedAt: Date.now() } : {}),
    };
    if (row) await ctx.db.patch(row._id, sent);
    else await ctx.db.insert("freeKeyOffer", { copyId: args.copyId, ...sent });
  },
});

/** Send Me a Free Key: asks the licence service to email the key to `email`. */
export const send = action({
  args: { email: v.string() },
  handler: async (ctx, args): Promise<{ sentTo: string }> => {
    const copyId = (await ctx.runQuery(internal.licence.freeKey.prepare, {})) ?? newCopyId();
    await ctx.runMutation(internal.licence.freeKey.remember, { copyId });
    const copyUrl = (process.env.SITE_URL ?? "").trim();
    if (!copyUrl) {
      throw new ConvexError({
        code: "no_site_url",
        message: "This copy doesn't know its own address yet: set SITE_URL, then try again.",
      });
    }
    const service = (
      process.env.TAKEWON_LICENSE_SERVICE_URL?.trim() || DEFAULT_LICENCE_SERVICE_URL
    ).replace(/\/+$/, "");
    const email = args.email.trim();
    let answer: { outcome?: string; message?: string } = {};
    try {
      const response = await fetch(`${service}/licence/register`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, copyId, copyUrl }),
      });
      answer = (await response.json().catch(() => ({}))) as typeof answer;
      if (!response.ok && !answer.message) answer = { outcome: "failed" };
    } catch {
      answer = { outcome: "failed" };
    }
    if (answer.outcome !== "sent") {
      throw new ConvexError({
        code: "free_key_refused",
        message:
          answer.message ??
          "takewon's licence service couldn't be reached. Check this server can reach the internet, then try again.",
      });
    }
    const sentTo = email.toLowerCase();
    await ctx.runMutation(internal.licence.freeKey.remember, { copyId, sentTo });
    return { sentTo };
  },
});
