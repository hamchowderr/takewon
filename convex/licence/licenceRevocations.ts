import { signRefundList } from "@takewon/license";
import { v } from "convex/values";

import { internal } from "../_generated/api";
import { httpAction, internalMutation, internalQuery } from "../_generated/server";
import { canIssue, signing } from "./licenceIssuing";

/**
 * The refund list. A Business key whose payment was refunded in full or disputed is
 * revoked here, and GET /licence/revocations publishes every revoked licence id as a
 * signed TKWR1 list that copies read once a day (packages/license verifyRefundList).
 * Ids carry no personal data, so the list is public.
 *
 * Stripe names only the payment in a refund or a dispute, so the payment each invoice
 * was paid with is kept when Stripe reports it (invoice_payment.paid).
 */

const revokeReason = v.union(v.literal("refund"), v.literal("dispute"));

/** The licence id a Business key bought with this invoice carries (businessLicence). */
export function licenceIdFor(invoiceId: string): string {
  return `lic_${invoiceId}`;
}

/** Keeps which payment paid an invoice. Safe to call twice. */
export const recordPayment = internalMutation({
  args: {
    invoiceId: v.string(),
    paymentIntent: v.optional(v.string()),
    charge: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const { paymentIntent, charge } = args;
    const existing = paymentIntent
      ? await ctx.db
          .query("stripeInvoicePayments")
          .withIndex("by_payment_intent", (q) => q.eq("paymentIntent", paymentIntent))
          .first()
      : charge
        ? await ctx.db
            .query("stripeInvoicePayments")
            .withIndex("by_charge", (q) => q.eq("charge", charge))
            .first()
        : null;
    if (existing) return;
    if (!paymentIntent && !charge) return;
    await ctx.db.insert("stripeInvoicePayments", args);
  },
});

/**
 * Revokes the key a refunded or disputed payment bought. Returns whether a key was
 * revoked now; a payment that bought no key, or a key already revoked, changes nothing.
 */
export const revokeForPayment = internalMutation({
  args: {
    paymentIntent: v.optional(v.string()),
    charge: v.optional(v.string()),
    reason: revokeReason,
  },
  returns: v.boolean(),
  handler: async (ctx, args) => {
    const { paymentIntent, charge } = args;
    const byIntent = paymentIntent
      ? await ctx.db
          .query("stripeInvoicePayments")
          .withIndex("by_payment_intent", (q) => q.eq("paymentIntent", paymentIntent))
          .first()
      : null;
    const payment =
      byIntent ??
      (charge
        ? await ctx.db
            .query("stripeInvoicePayments")
            .withIndex("by_charge", (q) => q.eq("charge", charge))
            .first()
        : null);
    if (!payment) return false;
    const licence = await ctx.db
      .query("issuedLicences")
      .withIndex("by_invoice", (q) => q.eq("invoiceId", payment.invoiceId))
      .unique();
    if (!licence || licence.revokedAt !== undefined) return false;
    await ctx.db.patch(licence._id, { revokedAt: Date.now(), revokedReason: args.reason });
    return true;
  },
});

/** Every revoked licence id. */
export const revokedIds = internalQuery({
  args: {},
  returns: v.array(v.string()),
  handler: async (ctx) => {
    const rows = await ctx.db
      .query("issuedLicences")
      .withIndex("by_revoked", (q) => q.gt("revokedAt", 0))
      .take(10_000);
    return rows.flatMap((row) => (row.invoiceId ? [licenceIdFor(row.invoiceId)] : []));
  },
});

/** GET /licence/revocations: the signed refund list, on the licence service only. */
export const revocationsList = httpAction(async (ctx) => {
  if (!canIssue()) return new Response("Not found", { status: 404 });
  const revoked = await ctx.runQuery(internal.licence.licenceRevocations.revokedIds, {});
  const keys = signing();
  const list = signRefundList(
    { v: 1, kid: keys.kid, iat: Math.floor(Date.now() / 1000), revoked },
    keys.privateKeyHex,
  );
  return new Response(list, {
    status: 200,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "public, max-age=300",
    },
  });
});
