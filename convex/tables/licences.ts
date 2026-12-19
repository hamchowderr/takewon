import { defineTable } from "convex/server";
import { v } from "convex/values";

export const licencesTables = {
  // Keys this deployment issued as the licence service (takewon's own backend): one row per
  // paid invoice or free sign-up, so a retried payment never makes a second key or email,
  // and a lost key can be sent again (convex/licence/licenceIssuing.ts).
  issuedLicences: defineTable({
    // The Stripe invoice (`in_…`) a Business key was bought with. None for a free key.
    invoiceId: v.optional(v.string()),
    // A free Registered key's mailbox (lib/emailKey.ts): one free key per mailbox.
    mailbox: v.optional(v.string()),
    // The copy that last asked for a free key (its deployment id).
    copyId: v.optional(v.string()),
    edition: v.union(v.literal("registered"), v.literal("paid")),
    email: v.string(),
    name: v.string(),
    key: v.string(),
    // When its updates end, Unix seconds.
    updatesUntil: v.optional(v.number()),
    // The buyer's copy, when known, for the email's Activate Licence Key button.
    copyUrl: v.optional(v.string()),
    issuedAt: v.number(),
    emailedAt: v.optional(v.number()),
    // When its payment was refunded in full or disputed: the key is on the refund list
    // (GET /licence/revocations) from then on.
    revokedAt: v.optional(v.number()),
    revokedReason: v.optional(v.union(v.literal("refund"), v.literal("dispute"))),
  })
    .index("by_invoice", ["invoiceId"])
    .index("by_email", ["email"])
    .index("by_mailbox", ["mailbox"])
    .index("by_revoked", ["revokedAt"]),

  // Which Stripe payment paid which invoice (event invoice_payment.paid), so a refund or a
  // dispute, which names only the payment, finds the licence it bought.
  stripeInvoicePayments: defineTable({
    invoiceId: v.string(),
    paymentIntent: v.optional(v.string()),
    charge: v.optional(v.string()),
  })
    .index("by_payment_intent", ["paymentIntent"])
    .index("by_charge", ["charge"]),
  // The licence key pasted on the Plan page: at most one row for the whole copy. It wins
  // over the Convex setting TAKEWON_LICENSE_KEY (convex/lib/plan.ts).
  // The free-key window (freeKey.ts): at most one row for the whole copy. Its id names the
  // copy to the licence service; Skip and Send are remembered so the window shows once.
  freeKeyOffer: defineTable({
    copyId: v.string(),
    skippedAt: v.optional(v.number()),
    sentAt: v.optional(v.number()),
    sentTo: v.optional(v.string()),
  }),
  licenceKey: defineTable({
    key: v.string(),
    // Who pasted it (a Better Auth user id), and when.
    setBy: v.string(),
    setAt: v.number(),
  }),
  // The newest refund list this copy has read from the licence service (convex/team/refundList.ts):
  // the signed TKWR1 text as it came, and when it was made. One row.
  licenceRefundList: defineTable({
    list: v.string(),
    iat: v.number(),
    fetchedAt: v.number(),
  }),
};
