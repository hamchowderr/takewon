import type { PaidInvoice } from "@takewon/license";
import Stripe from "stripe";

import { internal } from "../_generated/api";
import { httpAction } from "../_generated/server";
import { canIssue } from "./licenceIssuing";

/**
 * Stripe tells takewon's licence service that an invoice was paid (event `invoice.paid`).
 * An invoice with a line on a takewon Business product (TAKEWON_STRIPE_BUSINESS_PRODUCTS,
 * comma-separated product ids) buys one Business key, emailed to the invoice's address, as
 * n8n emails a key after a Business purchase. Any amount counts. Every other paid invoice
 * on the Stripe account is answered and left alone.
 *
 * The signature is checked on the raw body by Stripe's own library before anything is read.
 * Issuing is keyed on the invoice id, so Stripe's retries make one key and one email.
 *
 * The same address takes the events behind the refund list (convex/licence/licenceRevocations.ts):
 * `invoice_payment.paid` says which payment paid an invoice, and `charge.refunded` (a
 * refund in full) or `charge.dispute.created` revokes the key that payment bought. A
 * partial refund revokes nothing.
 */

/** Product ids whose paid invoice buys a Business key. */
export function businessProducts(
  value = process.env.TAKEWON_STRIPE_BUSINESS_PRODUCTS,
): Set<string> {
  return new Set(
    (value ?? "")
      .split(",")
      .map((id) => id.trim())
      .filter(Boolean),
  );
}

function idOf(value: unknown): string | null {
  if (typeof value === "string") return value;
  if (value && typeof value === "object" && typeof (value as { id?: unknown }).id === "string") {
    return (value as { id: string }).id;
  }
  return null;
}

/** The product a line is for, in either shape Stripe has sent it. */
function lineProduct(line: unknown): string | null {
  if (!line || typeof line !== "object") return null;
  const l = line as {
    pricing?: { price_details?: { product?: unknown } | null } | null;
    price?: { product?: unknown } | null;
  };
  return idOf(l.pricing?.price_details?.product) ?? idOf(l.price?.product);
}

/**
 * The paid invoice an event describes, when it is a paid invoice for a takewon Business
 * product; null for anything else.
 */
export function businessInvoice(
  event: { type: string; data: { object: unknown } },
  products: Set<string>,
): PaidInvoice | null {
  if (event.type !== "invoice.paid" || products.size === 0) return null;
  const invoice = event.data.object as {
    id?: unknown;
    status?: unknown;
    customer_email?: unknown;
    customer_name?: unknown;
    status_transitions?: { paid_at?: unknown } | null;
    created?: unknown;
    lines?: { data?: unknown[] } | null;
  };
  if (typeof invoice.id !== "string" || invoice.status !== "paid") return null;
  const lines = invoice.lines?.data ?? [];
  if (!lines.some((line) => products.has(lineProduct(line) ?? ""))) return null;
  const email = typeof invoice.customer_email === "string" ? invoice.customer_email.trim() : "";
  if (!email) return null;
  const name =
    typeof invoice.customer_name === "string" && invoice.customer_name.trim()
      ? invoice.customer_name.trim()
      : email;
  const paidAt =
    typeof invoice.status_transitions?.paid_at === "number"
      ? invoice.status_transitions.paid_at
      : typeof invoice.created === "number"
        ? invoice.created
        : Math.floor(Date.now() / 1000);
  return { id: invoice.id, paidAt, email, name };
}

/** Which payment paid an invoice, from an `invoice_payment.paid` event; null otherwise. */
export function invoicePayment(event: {
  type: string;
  data: { object: unknown };
}): { invoiceId: string; paymentIntent?: string; charge?: string } | null {
  if (event.type !== "invoice_payment.paid") return null;
  const object = event.data.object as {
    invoice?: unknown;
    status?: unknown;
    payment?: { payment_intent?: unknown; charge?: unknown } | null;
  };
  const invoiceId = idOf(object.invoice);
  if (!invoiceId || object.status !== "paid") return null;
  const paymentIntent = idOf(object.payment?.payment_intent);
  const charge = idOf(object.payment?.charge);
  if (!paymentIntent && !charge) return null;
  return {
    invoiceId,
    ...(paymentIntent ? { paymentIntent } : {}),
    ...(charge ? { charge } : {}),
  };
}

/** The payment a full refund or a dispute takes back; null for anything else. */
export function takenBack(event: { type: string; data: { object: unknown } }): {
  paymentIntent?: string;
  charge?: string;
  reason: "refund" | "dispute";
} | null {
  const object = event.data.object as {
    id?: unknown;
    refunded?: unknown;
    charge?: unknown;
    payment_intent?: unknown;
  };
  let charge: string | null;
  let reason: "refund" | "dispute";
  if (event.type === "charge.refunded") {
    if (object.refunded !== true) return null;
    charge = idOf(object.id);
    reason = "refund";
  } else if (event.type === "charge.dispute.created") {
    charge = idOf(object.charge);
    reason = "dispute";
  } else {
    return null;
  }
  const paymentIntent = idOf(object.payment_intent);
  if (!paymentIntent && !charge) return null;
  return {
    reason,
    ...(paymentIntent ? { paymentIntent } : {}),
    ...(charge ? { charge } : {}),
  };
}

export const stripeInvoicePaid = httpAction(async (ctx, request) => {
  const secret = process.env.STRIPE_LICENCE_WEBHOOK_SECRET?.trim();
  if (!secret || !canIssue()) return new Response("Not found", { status: 404 });
  const signature = request.headers.get("stripe-signature");
  if (!signature) return new Response("Missing Stripe-Signature", { status: 400 });
  const body = await request.text();
  let event: Stripe.Event;
  try {
    event = await Stripe.webhooks.constructEventAsync(
      body,
      signature,
      secret,
      undefined,
      Stripe.createSubtleCryptoProvider(),
    );
  } catch {
    return new Response("Bad signature", { status: 400 });
  }
  const payment = invoicePayment(event);
  if (payment) {
    await ctx.runMutation(internal.licence.licenceRevocations.recordPayment, payment);
    return Response.json({ received: true });
  }
  const back = takenBack(event);
  if (back) {
    const revoked = await ctx.runMutation(
      internal.licence.licenceRevocations.revokeForPayment,
      back,
    );
    return Response.json({ received: true, revoked });
  }
  const invoice = businessInvoice(event, businessProducts());
  if (!invoice) return Response.json({ received: true, issued: false });
  const result = await ctx.runAction(internal.licence.licenceIssuing.issueForInvoice, { invoice });
  return Response.json({ received: true, issued: result.created });
});
