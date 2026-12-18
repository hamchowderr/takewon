import { afterEach, describe, expect, test } from "vitest";

import { api, internal } from "../_generated/api";
import { forgetNews, SIGN_UP_WORDING, SETTINGS_WORDING, WEBSITE_WORDING } from "../lib/news";
import { newsToken } from "../lib/newsToken";
import { addPerson, backend } from "../test.setup";

// Product news consent: an unticked box at sign-up, a Subscribe button in Settings that confirms by email, a website box
// that confirms by email, one-click unsubscribe, and a record of every change.

afterEach(() => {
  delete process.env.OPERATOR_EMAILS;
  delete process.env.NEWS_SIGNUP_ORIGINS;
});

const records = (t: ReturnType<typeof backend>) =>
  t.run((ctx) => ctx.db.query("consentRecords").collect());
const subscriber = (t: ReturnType<typeof backend>, email: string) =>
  t.run((ctx) =>
    ctx.db
      .query("subscribers")
      .withIndex("by_email", (q) => q.eq("email", email))
      .first(),
  );

describe("my product news", () => {
  test("Subscribe sends a confirmation link; it starts only once that is clicked", async () => {
    const t = backend();
    const maya = await addPerson(t, "Maya Ortiz");
    expect((await maya.as.query(api.team.news.mine, {})).status).toBe("none");

    expect(await maya.as.mutation(api.team.news.subscribeMine, {})).toBe("sent");
    const waiting = await maya.as.query(api.team.news.mine, {});
    expect(waiting.status).toBe("pending");
    expect(waiting.since).toBeNull();
    const booked = await t.run((ctx) => ctx.db.system.query("_scheduled_functions").collect());
    expect(booked.map((job) => job.name)).toContain("team/broadcasts:sendConfirmation");

    const token = await newsToken({
      purpose: "confirm",
      email: "maya.ortiz@example.test",
      issuedAt: Date.now() + 2000,
    });
    expect(await t.mutation(internal.team.news.confirm, { token })).toBe("maya.ortiz@example.test");
    const on = await maya.as.query(api.team.news.mine, {});
    expect(on.status).toBe("subscribed");
    expect(on.since).toBeTypeOf("number");
    expect(await maya.as.mutation(api.team.news.subscribeMine, {})).toBe("subscribed");

    await maya.as.mutation(api.team.news.unsubscribeMine, {});
    expect((await maya.as.query(api.team.news.mine, {})).status).toBe("none");
    expect((await records(t)).map((row) => [row.action, row.source, row.wording])).toEqual([
      ["requested", "settings", SETTINGS_WORDING],
      ["given", "settings", SETTINGS_WORDING],
      ["withdrawn", "settings", SETTINGS_WORDING],
    ]);
  });

  test("a subscription still waiting for its link can be cancelled", async () => {
    const t = backend();
    const maya = await addPerson(t, "Maya Ortiz");
    await maya.as.mutation(api.team.news.subscribeMine, {});
    await maya.as.mutation(api.team.news.unsubscribeMine, {});
    expect((await maya.as.query(api.team.news.mine, {})).status).toBe("none");
    // The link in the email no longer starts it.
    const token = await newsToken({
      purpose: "confirm",
      email: "maya.ortiz@example.test",
      issuedAt: Date.now() + 2000,
    });
    expect(await t.mutation(internal.team.news.confirm, { token })).toBeNull();
  });

  test("asking for the link over and over is limited per address", async () => {
    const t = backend();
    const maya = await addPerson(t, "Maya Ortiz");
    const answers = [];
    for (let at = 0; at < 4; at++)
      answers.push(await maya.as.mutation(api.team.news.subscribeMine, {}));
    expect(answers).toContain("busy");
  });

  test("a ticked box at sign-up subscribes, with the words beside it", async () => {
    const t = backend();
    const maya = await addPerson(t, "Maya Ortiz");
    await t.mutation(internal.team.news.fromSignUp, {
      userId: maya.id,
      email: "Maya.Ortiz@example.test",
      networkKey: "net_abc",
      userAgent: "Firefox",
    });
    expect((await maya.as.query(api.team.news.mine, {})).status).toBe("subscribed");
    const [row] = await records(t);
    expect(row).toMatchObject({
      email: "maya.ortiz@example.test",
      action: "given",
      source: "signup",
      wording: SIGN_UP_WORDING,
      networkKey: "net_abc",
      userAgent: "Firefox",
    });
  });
});

describe("the website's newsletter box", () => {
  test("waits for the emailed confirmation before anything is sent (double opt-in)", async () => {
    const t = backend();
    expect(
      await t.mutation(internal.team.news.requestFromWebsite, { email: " Ana@Example.com " }),
    ).toBe("ok");
    expect((await subscriber(t, "ana@example.com"))?.status).toBe("pending");
    const booked = await t.run((ctx) => ctx.db.system.query("_scheduled_functions").collect());
    expect(booked.map((job) => job.name)).toContain("team/broadcasts:sendConfirmation");

    const token = await newsToken({
      purpose: "confirm",
      email: "ana@example.com",
      issuedAt: Date.now(),
    });
    expect(await t.mutation(internal.team.news.confirm, { token })).toBe("ana@example.com");
    expect((await subscriber(t, "ana@example.com"))?.status).toBe("subscribed");
    expect((await records(t)).map((row) => [row.action, row.source, row.wording])).toEqual([
      ["requested", "website", WEBSITE_WORDING],
      ["given", "website", WEBSITE_WORDING],
    ]);
  });

  test("refuses a bad address, an old link, and a link after unsubscribing", async () => {
    const t = backend();
    expect(await t.mutation(internal.team.news.requestFromWebsite, { email: "not an email" })).toBe(
      "invalid",
    );
    await t.mutation(internal.team.news.requestFromWebsite, { email: "ana@example.com" });
    const old = await newsToken({
      purpose: "confirm",
      email: "ana@example.com",
      issuedAt: Date.now() - 8 * 24 * 60 * 60 * 1000,
    });
    expect(await t.mutation(internal.team.news.confirm, { token: old })).toBeNull();
    expect(await t.mutation(internal.team.news.confirm, { token: "made.up" })).toBeNull();

    const fresh = await newsToken({
      purpose: "confirm",
      email: "ana@example.com",
      issuedAt: Date.now(),
    });
    await t.mutation(internal.team.news.confirm, { token: fresh });
    const stop = await newsToken({ purpose: "unsubscribe", email: "ana@example.com" });
    await t.mutation(internal.team.news.unsubscribe, { token: stop });
    expect(await t.mutation(internal.team.news.confirm, { token: fresh })).toBeNull();
    expect((await subscriber(t, "ana@example.com"))?.status).toBe("unsubscribed");
  });

  test("an address that already gets news gets no second confirmation", async () => {
    const t = backend();
    const maya = await addPerson(t, "Maya Ortiz");
    await t.mutation(internal.team.news.fromSignUp, {
      userId: maya.id,
      email: "maya.ortiz@example.test",
    });
    await t.mutation(internal.team.news.requestFromWebsite, { email: "maya.ortiz@example.test" });
    const booked = await t.run((ctx) => ctx.db.system.query("_scheduled_functions").collect());
    expect(booked.map((job) => job.name)).not.toContain("team/broadcasts:sendConfirmation");
  });

  test("takes a plain form post and says to check the inbox; a bot's hidden field does nothing", async () => {
    const t = backend();
    const form = (fields: Record<string, string>) =>
      t.fetch("/email/news/subscribe", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams(fields).toString(),
      });
    const answer = await form({ email: "ana@example.com" });
    expect(await answer.text()).toContain("Check your inbox");
    await form({ email: "bot@example.com", website: "http://spam" });
    expect(await subscriber(t, "bot@example.com")).toBeNull();
    expect((await subscriber(t, "ana@example.com"))?.status).toBe("pending");
  });

  test("answers a browser on an allowed site with CORS, and no one else", async () => {
    process.env.NEWS_SIGNUP_ORIGINS = "https://takewon.com";
    const t = backend();
    const call = (origin: string) =>
      t.fetch("/email/news/subscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json", Origin: origin },
        body: JSON.stringify({ email: "ana@example.com" }),
      });
    const ok = await call("https://takewon.com");
    expect(ok.status).toBe(200);
    expect(ok.headers.get("access-control-allow-origin")).toBe("https://takewon.com");
    const other = await call("https://elsewhere.example");
    expect(other.headers.get("access-control-allow-origin")).toBeNull();
    const preflight = await t.fetch("/email/news/subscribe", {
      method: "OPTIONS",
      headers: { Origin: "https://elsewhere.example" },
    });
    expect(preflight.status).toBe(403);
  });
});

describe("the confirmation link", () => {
  test("opening it asks first; the button confirms, and an old link says so", async () => {
    const t = backend();
    await t.mutation(internal.team.news.requestFromWebsite, { email: "ana@example.com" });
    const token = await newsToken({
      purpose: "confirm",
      email: "ana@example.com",
      issuedAt: Date.now(),
    });
    const page = await t.fetch(`/email/news/confirm?token=${encodeURIComponent(token)}`);
    expect(page.status).toBe(200);
    expect(await page.text()).toContain("Yes, send me product news");
    expect((await subscriber(t, "ana@example.com"))?.status).toBe("pending");

    const pressed = await t.fetch("/email/news/confirm", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: `token=${encodeURIComponent(token)}`,
    });
    expect(await pressed.text()).toContain("ana@example.com will get product news");
    expect((await subscriber(t, "ana@example.com"))?.status).toBe("subscribed");

    const old = await t.fetch("/email/news/confirm", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: "token=made.up",
    });
    expect(await old.text()).toContain("That link has expired");
  });
});

describe("unsubscribing from product news", () => {
  test("opening the link changes nothing; the button and one-click do", async () => {
    const t = backend();
    const maya = await addPerson(t, "Maya Ortiz");
    await t.mutation(internal.team.news.fromSignUp, {
      userId: maya.id,
      email: "maya.ortiz@example.test",
    });
    const token = await newsToken({ purpose: "unsubscribe", email: "maya.ortiz@example.test" });
    const page = await t.fetch(`/email/news/unsubscribe?token=${encodeURIComponent(token)}`);
    expect(await page.text()).toContain("Unsubscribe");
    expect((await maya.as.query(api.team.news.mine, {})).status).toBe("subscribed");

    const oneClick = await t.fetch(`/email/news/unsubscribe?token=${encodeURIComponent(token)}`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: "List-Unsubscribe=One-Click",
    });
    expect(oneClick.status).toBe(200);
    expect((await maya.as.query(api.team.news.mine, {})).status).toBe("none");
    expect((await records(t)).at(-1)).toMatchObject({
      action: "withdrawn",
      source: "unsubscribe_link",
    });
  });

  test("a spam complaint stops product news", async () => {
    const t = backend();
    const maya = await addPerson(t, "Maya Ortiz");
    await t.mutation(internal.team.news.fromSignUp, {
      userId: maya.id,
      email: "maya.ortiz@example.test",
    });
    await t.mutation(internal.team.email.recordProblem, {
      email: "maya.ortiz@example.test",
      kind: "complaint",
      permanent: true,
      reason: "abuse",
      at: Date.now(),
    });
    expect((await maya.as.query(api.team.news.mine, {})).status).toBe("none");
    expect((await records(t)).at(-1)).toMatchObject({ action: "withdrawn", source: "complaint" });
  });

  test("deleting an account removes its subscription and records", async () => {
    const t = backend();
    const maya = await addPerson(t, "Maya Ortiz");
    await t.mutation(internal.team.news.fromSignUp, {
      userId: maya.id,
      email: "maya.ortiz@example.test",
    });
    await t.run((ctx) => forgetNews(ctx, { userId: maya.id, email: "maya.ortiz@example.test" }));
    expect(await subscriber(t, "maya.ortiz@example.test")).toBeNull();
    expect(await records(t)).toEqual([]);
  });
});

describe("the Subscribers page", () => {
  test("is for the operator only, and finds addresses by how they start", async () => {
    process.env.OPERATOR_EMAILS = "owner@example.test";
    const t = backend();
    const owner = await addPerson(t, "Owner");
    const customer = await addPerson(t, "Customer");
    await t.mutation(internal.team.news.fromSignUp, {
      userId: customer.id,
      email: "customer@example.test",
    });
    await t.mutation(internal.team.news.requestFromWebsite, { email: "ana@example.com" });

    await expect(customer.as.query(api.team.news.counts, {})).rejects.toThrow(/operator/);
    expect(await owner.as.query(api.team.news.counts, {})).toEqual({
      subscribed: 1,
      pending: 1,
      unsubscribed: 0,
    });
    const found = await owner.as.query(api.team.news.list, {
      search: "Cust",
      paginationOpts: { cursor: null, numItems: 10 },
    });
    expect(found.page.map((row) => row.email)).toEqual(["customer@example.test"]);
    const pending = await owner.as.query(api.team.news.list, {
      status: "pending",
      paginationOpts: { cursor: null, numItems: 10 },
    });
    expect(pending.page.map((row) => row.email)).toEqual(["ana@example.com"]);

    expect(await owner.as.mutation(api.team.news.stopFor, { email: "customer@example.test" })).toBe(
      true,
    );
    const history = await owner.as.query(api.team.news.history, { email: "customer@example.test" });
    expect(history.map((row) => [row.action, row.source])).toEqual([
      ["withdrawn", "operator"],
      ["given", "signup"],
    ]);
  });
});
