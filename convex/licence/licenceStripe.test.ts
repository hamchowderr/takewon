import { verifyKey, verifyRefundList } from "@takewon/license";
import Stripe from "stripe";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import vectors from "../../packages/license/test/vectors.json";
import { businessInvoice, businessProducts, invoicePayment, takenBack } from "./licenceStripe";
import { backend } from "../test.setup";

// Stripe tells the licence service an invoice was paid: an invoice for the takewon Business
// product buys one Business key, emailed once, however often Stripe sends the event.

const TEST_KEYS = { [vectors.kid]: vectors.publicKey };

vi.mock("@takewon/license", async (original) => {
  const real = await original<typeof import("@takewon/license")>();
  return {
    ...real,
    issueBusinessKey: (...args: Parameters<typeof real.issueBusinessKey>) =>
      real.issueBusinessKey(args[0], args[1], { ...args[2], publicKeys: TEST_KEYS }),
  };
});

const SECRET = "whsec_test_saltwater";
const BUSINESS = "prod_TakewonBusiness";

function invoicePaid(overrides: { product?: string; id?: string; email?: string | null } = {}) {
  return {
    id: "evt_1",
    object: "event",
    type: "invoice.paid",
    data: {
      object: {
        id: overrides.id ?? "in_1Saltwater",
        object: "invoice",
        status: "paid",
        customer_email: overrides.email === undefined ? "Rosa@Saltwater.test" : overrides.email,
        customer_name: "Saltwater Media",
        created: 1_765_000_000,
        status_transitions: { paid_at: 1_765_020_000 },
        lines: {
          data: [{ pricing: { price_details: { product: overrides.product ?? BUSINESS } } }],
        },
      },
    },
  };
}

let sent: { to: string; subject: string; text: string }[];

beforeEach(() => {
  process.env.TOSEND_API_KEY = "tsend_test";
  process.env.EMAIL_FROM = "keys@takewon.test";
  process.env.TAKEWON_LICENSE_SIGNING_KEY = vectors.privateKey;
  process.env.TAKEWON_LICENSE_SIGNING_KID = vectors.kid;
  process.env.STRIPE_LICENCE_WEBHOOK_SECRET = SECRET;
  process.env.TAKEWON_STRIPE_BUSINESS_PRODUCTS = `prod_Other, ${BUSINESS}`;
  sent = [];
  vi.stubGlobal("fetch", async (_input: RequestInfo | URL, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body ?? "{}"));
    sent.push({ to: body.to?.[0]?.email ?? body.to, subject: body.subject, text: body.text });
    return new Response(JSON.stringify({ message_id: "m1" }), { status: 200 });
  });
  vi.useFakeTimers();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  for (const name of [
    "TOSEND_API_KEY",
    "EMAIL_FROM",
    "TAKEWON_LICENSE_SIGNING_KEY",
    "TAKEWON_LICENSE_SIGNING_KID",
    "STRIPE_LICENCE_WEBHOOK_SECRET",
    "TAKEWON_STRIPE_BUSINESS_PRODUCTS",
  ]) {
    delete process.env[name];
  }
});

async function deliver(t: ReturnType<typeof backend>, event: object, secret = SECRET) {
  const payload = JSON.stringify(event);
  const header = await Stripe.webhooks.generateTestHeaderStringAsync({
    payload,
    secret,
    cryptoProvider: Stripe.createSubtleCryptoProvider(),
  });
  return t.fetch("/stripe/licence-invoice", {
    method: "POST",
    headers: { "Content-Type": "application/json", "Stripe-Signature": header },
    body: payload,
  });
}

const rows = (t: ReturnType<typeof backend>) =>
  t.run((ctx) => ctx.db.query("issuedLicences").collect());

describe("a paid takewon Business invoice from Stripe", () => {
  test("emails one Business key the app accepts", async () => {
    const t = backend();
    const answer = await deliver(t, invoicePaid());
    expect(answer.status).toBe(200);
    expect(await answer.json()).toEqual({ received: true, issued: true });
    await t.finishAllScheduledFunctions(vi.runAllTimers);

    const [row] = await rows(t);
    expect(row).toMatchObject({
      edition: "paid",
      invoiceId: "in_1Saltwater",
      name: "Saltwater Media",
    });
    const checked = verifyKey(row!.key, TEST_KEYS);
    expect(checked.ok && checked.licence.edition).toBe("paid");
    expect(sent).toHaveLength(1);
    expect(sent[0]!.to).toBe("rosa@saltwater.test");
  });

  test("sent five times makes one key and one email", async () => {
    const t = backend();
    for (let i = 0; i < 5; i++) {
      expect((await deliver(t, invoicePaid())).status).toBe(200);
    }
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(await rows(t)).toHaveLength(1);
    expect(sent).toHaveLength(1);
  });

  test("a bad or missing signature gets 400 and issues nothing", async () => {
    const t = backend();
    expect((await deliver(t, invoicePaid(), "whsec_someone_else")).status).toBe(400);
    const unsigned = await t.fetch("/stripe/licence-invoice", {
      method: "POST",
      body: JSON.stringify(invoicePaid()),
    });
    expect(unsigned.status).toBe(400);
    expect(await rows(t)).toHaveLength(0);
  });

  test("another product's paid invoice is answered and left alone", async () => {
    const t = backend();
    const answer = await deliver(t, invoicePaid({ product: "prod_Consulting" }));
    expect(answer.status).toBe(200);
    expect(await answer.json()).toEqual({ received: true, issued: false });
    expect(await rows(t)).toHaveLength(0);
  });

  test("without the webhook secret the address is not there", async () => {
    delete process.env.STRIPE_LICENCE_WEBHOOK_SECRET;
    const t = backend();
    expect((await deliver(t, invoicePaid())).status).toBe(404);
  });
});

describe("businessInvoice", () => {
  const products = businessProducts(` ${BUSINESS} ,`);

  test("reads the older line shape too", () => {
    const event = invoicePaid();
    event.data.object.lines.data = [{ price: { product: { id: BUSINESS } } } as never];
    expect(businessInvoice(event, products)).toEqual({
      id: "in_1Saltwater",
      paidAt: 1_765_020_000,
      email: "Rosa@Saltwater.test",
      name: "Saltwater Media",
    });
  });

  test("ignores other events, unpaid invoices and invoices without an address", () => {
    expect(businessInvoice({ ...invoicePaid(), type: "invoice.created" }, products)).toBeNull();
    const open = invoicePaid();
    (open.data.object as { status: string }).status = "open";
    expect(businessInvoice(open, products)).toBeNull();
    expect(businessInvoice(invoicePaid({ email: null }), products)).toBeNull();
    expect(businessInvoice(invoicePaid(), new Set())).toBeNull();
  });
});

function stripeEvent(type: string, object: object, id = "evt_x") {
  return { id, object: "event", type, data: { object } };
}

const paidWith = (pi = "pi_1Saltwater") =>
  stripeEvent("invoice_payment.paid", {
    id: "inpay_1",
    object: "invoice_payment",
    invoice: "in_1Saltwater",
    status: "paid",
    payment: { type: "payment_intent", payment_intent: pi },
  });

const refunded = (refundedInFull = true) =>
  stripeEvent("charge.refunded", {
    id: "ch_1Saltwater",
    object: "charge",
    payment_intent: "pi_1Saltwater",
    refunded: refundedInFull,
  });

const disputed = stripeEvent("charge.dispute.created", {
  id: "dp_1",
  object: "dispute",
  charge: "ch_1Saltwater",
  payment_intent: "pi_1Saltwater",
});

async function refundList(t: ReturnType<typeof backend>) {
  const answer = await t.fetch("/licence/revocations", { method: "GET" });
  expect(answer.status).toBe(200);
  const checked = verifyRefundList(await answer.text(), TEST_KEYS);
  if (!checked.ok) throw new Error(checked.problem);
  return [...checked.revoked];
}

describe("a refunded or disputed Business key", () => {
  test("a full refund puts the key on the signed refund list, once", async () => {
    const t = backend();
    await deliver(t, invoicePaid());
    await deliver(t, paidWith());
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(await refundList(t)).toEqual([]);

    const first = await deliver(t, refunded());
    expect(await first.json()).toEqual({ received: true, revoked: true });
    const again = await deliver(t, refunded());
    expect(await again.json()).toEqual({ received: true, revoked: false });

    expect(await refundList(t)).toEqual(["lic_in_1Saltwater"]);
    const [row] = await rows(t);
    expect(row).toMatchObject({ revokedReason: "refund" });
  });

  test("a dispute revokes the key", async () => {
    const t = backend();
    await deliver(t, invoicePaid());
    await deliver(t, paidWith());
    expect(await (await deliver(t, disputed)).json()).toEqual({ received: true, revoked: true });
    expect(await refundList(t)).toEqual(["lic_in_1Saltwater"]);
  });

  test("a partial refund, or a payment that bought no key, revokes nothing", async () => {
    const t = backend();
    await deliver(t, invoicePaid());
    await deliver(t, paidWith());
    expect(await (await deliver(t, refunded(false))).json()).toEqual({
      received: true,
      issued: false,
    });
    await deliver(t, paidWith("pi_SomethingElse"));
    const other = stripeEvent("charge.refunded", {
      id: "ch_2",
      payment_intent: "pi_Unknown",
      refunded: true,
    });
    expect(await (await deliver(t, other)).json()).toEqual({ received: true, revoked: false });
    expect(await refundList(t)).toEqual([]);
  });

  test("a copy without the signing key has no refund list", async () => {
    delete process.env.TAKEWON_LICENSE_SIGNING_KEY;
    const t = backend();
    expect((await t.fetch("/licence/revocations", { method: "GET" })).status).toBe(404);
  });
});

describe("reading refund events", () => {
  test("invoice_payment.paid names the invoice and its payment", () => {
    expect(invoicePayment(paidWith())).toEqual({
      invoiceId: "in_1Saltwater",
      paymentIntent: "pi_1Saltwater",
    });
    expect(invoicePayment(refunded())).toBeNull();
  });

  test("only a full refund or a dispute takes a payment back", () => {
    expect(takenBack(refunded())).toEqual({
      reason: "refund",
      paymentIntent: "pi_1Saltwater",
      charge: "ch_1Saltwater",
    });
    expect(takenBack(refunded(false))).toBeNull();
    expect(takenBack(disputed)).toMatchObject({ reason: "dispute", charge: "ch_1Saltwater" });
    expect(takenBack(invoicePaid())).toBeNull();
  });
});
