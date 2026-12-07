import { businessLicence, issueBusinessKey, type PaidInvoice } from "@takewon/license";
import { ConvexError, v } from "convex/values";

import { internal } from "./_generated/api";
import { internalAction, internalMutation, internalQuery } from "./_generated/server";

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

function signing(): { kid: string; privateKeyHex: string } {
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
    const existing = await ctx.runQuery(internal.licenceIssuing.byInvoice, {
      invoiceId: args.invoice.id.trim(),
    });
    if (existing) return { created: false };
    const invoice: PaidInvoice = args.invoice;
    const keys = signing();
    const licence = businessLicence(invoice, keys.kid);
    const key = issueBusinessKey(invoice, keys);
    return await ctx.runMutation(internal.licenceIssuing.record, {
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
    await ctx.scheduler.runAfter(0, internal.email.sendLicenceKey, { licenceId: id });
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
