import { isEmailAddress } from "@takewon/email";
import {
  businessLicence,
  issueBusinessKey,
  issueRegisteredKey,
  type PaidInvoice,
} from "@takewon/license";
import { ConvexError, v } from "convex/values";

import { internal } from "../_generated/api";
import { internalAction, internalMutation, internalQuery } from "../_generated/server";
import { emailKey, isThrowawayEmail } from "../lib/emailKey";
import { limiter, waitLabel } from "../lib/limits";
import { queueEmail } from "../lib/emailQueue";

/**
 * takewon's own backend as the licence service: a paid Business invoice gets one signed
 * key, kept here and emailed once, as n8n emails a key after payment. Keys are checked
 * offline by each copy (convex/lib/plan.ts); nothing here is asked again after issuing.
 *
 * Only a deployment with the signing key (TAKEWON_LICENSE_SIGNING_KEY, the private seed
 * of the key id in TAKEWON_LICENSE_SIGNING_KID, k1 by default) can issue; any other copy
 * refuses.
 */

const invoiceArgs = {
  id: v.string(),
  paidAt: v.number(),
  email: v.string(),
  name: v.string(),
};

/** Whether this deployment can issue keys at all (the licence service). */
export function canIssue(): boolean {
  return Boolean(process.env.TAKEWON_LICENSE_SIGNING_KEY?.trim());
}

export function signing(): { kid: string; privateKeyHex: string } {
  const privateKeyHex = process.env.TAKEWON_LICENSE_SIGNING_KEY?.trim();
  if (!privateKeyHex) {
    throw new ConvexError({
      code: "no_signing_key",
      message: "This deployment can't issue licence keys: TAKEWON_LICENSE_SIGNING_KEY isn't set.",
    });
  }
  return { kid: process.env.TAKEWON_LICENSE_SIGNING_KID?.trim() || "k1", privateKeyHex };
}

/** Signs the Business key a paid invoice buys, keeps it and emails it. Safe to call twice. */
export const issueForInvoice = internalAction({
  args: { invoice: v.object(invoiceArgs), copyUrl: v.optional(v.string()) },
  handler: async (ctx, args): Promise<{ created: boolean }> => {
    const existing = await ctx.runQuery(internal.licence.licenceIssuing.byInvoice, {
      invoiceId: args.invoice.id.trim(),
    });
    if (existing) return { created: false };
    const invoice: PaidInvoice = args.invoice;
    const keys = signing();
    const licence = businessLicence(invoice, keys.kid);
    const key = issueBusinessKey(invoice, keys);
    return await ctx.runMutation(internal.licence.licenceIssuing.record, {
      invoiceId: licence.order ?? invoice.id,
      edition: "paid",
      email: licence.email,
      name: licence.name,
      key,
      ...(licence.updatesUntil !== null ? { updatesUntil: licence.updatesUntil } : {}),
      ...(args.copyUrl ? { copyUrl: args.copyUrl } : {}),
    });
  },
});

export const byInvoice = internalQuery({
  args: { invoiceId: v.string() },
  handler: (ctx, args) =>
    ctx.db
      .query("issuedLicences")
      .withIndex("by_invoice", (q) => q.eq("invoiceId", args.invoiceId))
      .unique(),
});

/**
 * Keeps an issued key and books its email, once per invoice: a second call for the same
 * invoice (a retried webhook) changes nothing and sends nothing.
 */
export const record = internalMutation({
  args: {
    invoiceId: v.string(),
    edition: v.union(v.literal("registered"), v.literal("paid")),
    email: v.string(),
    name: v.string(),
    key: v.string(),
    updatesUntil: v.optional(v.number()),
    copyUrl: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const existing = await ctx.db
      .query("issuedLicences")
      .withIndex("by_invoice", (q) => q.eq("invoiceId", args.invoiceId))
      .unique();
    if (existing) return { created: false };
    const id = await ctx.db.insert("issuedLicences", { ...args, issuedAt: Date.now() });
    await queueEmail(ctx, internal.team.email.sendLicenceKey, { licenceId: id });
    return { created: true };
  },
});

/** What the key email needs. */
export const forEmail = internalQuery({
  args: { licenceId: v.id("issuedLicences") },
  handler: (ctx, args) => ctx.db.get(args.licenceId),
});

export const markEmailed = internalMutation({
  args: { licenceId: v.id("issuedLicences") },
  handler: async (ctx, args) => {
    await ctx.db.patch(args.licenceId, { emailedAt: Date.now() });
  },
});

/** A copy's own address, as given for the email's Activate Licence Key button. */
export function copyAddress(value: string): string | null {
  try {
    const url = new URL(value.trim());
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    if (url.username || url.password || value.length > 300) return null;
    return url.origin + url.pathname.replace(/\/+$/, "");
  } catch {
    return null;
  }
}

export type Registered =
  | { outcome: "sent" }
  | { outcome: "invalid"; message: string }
  | { outcome: "busy"; message: string };

/**
 * A copy asks for a free Registered key, as n8n's "Send me a free license key" does: the
 * key is emailed, with an Activate Licence Key button back to that copy. The key reaching
 * the inbox is the proof of address, so there is no confirm step. A mailbox has one free
 * key: asking again re-sends it, pointing at the newest copy.
 */
export const register = internalMutation({
  args: { email: v.string(), copyId: v.string(), copyUrl: v.string() },
  handler: async (ctx, args): Promise<Registered> => {
    const email = args.email.trim().toLowerCase();
    const mailbox = emailKey(email);
    if (!mailbox || email.length > 254 || !isEmailAddress(email)) {
      return { outcome: "invalid", message: "That email address doesn't look right." };
    }
    if (isThrowawayEmail(email)) {
      return {
        outcome: "invalid",
        message: "Use an email address you keep: the key is sent there.",
      };
    }
    const copyUrl = copyAddress(args.copyUrl);
    const copyId = args.copyId.trim().slice(0, 128);
    if (!copyUrl || !copyId) {
      return { outcome: "invalid", message: "This copy didn't send its address." };
    }
    for (const [name, key] of [
      ["freeKeys", undefined],
      ["freeKeyToAddress", mailbox],
      ["freeKeyFromCopy", copyId],
    ] as const) {
      const limit = await limiter.limit(ctx, name, key ? { key } : {});
      if (!limit.ok) {
        return {
          outcome: "busy",
          message: `Too many free key requests. Try again ${waitLabel(limit.retryAfter ?? 60_000)}.`,
        };
      }
    }
    const existing = await ctx.db
      .query("issuedLicences")
      .withIndex("by_mailbox", (q) => q.eq("mailbox", mailbox))
      .first();
    if (existing) {
      await ctx.db.patch(existing._id, { copyUrl, copyId, emailedAt: undefined });
      await queueEmail(ctx, internal.team.email.sendLicenceKey, {
        licenceId: existing._id,
      });
      return { outcome: "sent" };
    }
    const issuedAt = Date.now();
    const lid = `lic_reg_${issuedAt.toString(36)}${Math.random().toString(36).slice(2, 10)}`;
    const key = issueRegisteredKey({ email, at: Math.floor(issuedAt / 1000), lid }, signing());
    const id = await ctx.db.insert("issuedLicences", {
      edition: "registered",
      mailbox,
      copyId,
      email,
      name: email,
      key,
      copyUrl,
      issuedAt,
    });
    await queueEmail(ctx, internal.team.email.sendLicenceKey, { licenceId: id });
    return { outcome: "sent" };
  },
});
