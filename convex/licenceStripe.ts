import type { PaidInvoice } from "@takewon/license";
import Stripe from "stripe";

import { internal } from "./_generated/api";
import { httpAction } from "./_generated/server";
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
  const invoice = businessInvoice(event, businessProducts());
  if (!invoice) return Response.json({ received: true, issued: false });
  const result = await ctx.runAction(internal.licenceIssuing.issueForInvoice, { invoice });
  return Response.json({ received: true, issued: result.created });
});
