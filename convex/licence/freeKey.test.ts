import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import vectors from "../../packages/license/test/vectors.json";
import { api } from "../_generated/api";
import { addPerson, addTeam, backend } from "../test.setup";

// The free-key window, n8n's "Get paid features for free (forever)": the owner of a
// self-hosted copy without a key is offered a free Registered key, which this copy asks
// takewon's licence service to email.

vi.mock("@takewon/license", async (original) => {
  const { default: v } = await import("../../packages/license/test/vectors.json");
  return {
    ...(await original<typeof import("@takewon/license")>()),
    PUBLIC_KEYS: { [v.kid]: v.publicKey },
  };
});

let calls: { url: string; body: Record<string, unknown> }[];
let reply: { status: number; body: Record<string, unknown> };

beforeEach(() => {
  calls = [];
  reply = { status: 200, body: { outcome: "sent" } };
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({ url: String(input), body: JSON.parse(String(init?.body ?? "{}")) });
    return new Response(JSON.stringify(reply.body), { status: reply.status });
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  for (const name of [
    "SITE_URL",
    "TAKEWON_EDITION",
    "TAKEWON_LICENSE_KEY",
    "TAKEWON_LICENSE_SERVICE_URL",
  ]) {
    delete process.env[name];
  }
});

async function copy() {
  const t = backend();
  process.env.SITE_URL = "https://clips.saltwater.test";
  const team = await addTeam(t, "Salt House");
  const rosa = await addPerson(t, "Rosa Diaz", [team], "owner");
  const maya = await addPerson(t, "Maya Ortiz", [team]);
  return { t, rosa, maya };
}

describe("the free-key offer", () => {
  test("opens for the owner of a copy with no key, with their email filled in", async () => {
    const { rosa, maya } = await copy();
    expect(await rosa.as.query(api.licence.freeKey.offer, {})).toEqual({
      email: "rosa.diaz@example.test",
      prompt: true,
      sentTo: null,
    });
    expect(await maya.as.query(api.licence.freeKey.offer, {})).toBeNull();
  });

  test("isn't offered on hosted, or once the copy has a key", async () => {
    const { rosa } = await copy();
    process.env.TAKEWON_EDITION = "hosted";
    expect(await rosa.as.query(api.licence.freeKey.offer, {})).toBeNull();
    delete process.env.TAKEWON_EDITION;
    process.env.TAKEWON_LICENSE_KEY = vectors.keys.registered.key;
    expect(await rosa.as.query(api.licence.freeKey.offer, {})).toBeNull();
  });

  test("Skip stops it opening by itself", async () => {
    const { rosa, maya } = await copy();
    await expect(maya.as.mutation(api.licence.freeKey.skip, {})).rejects.toThrow(/Only the person/);
    await rosa.as.mutation(api.licence.freeKey.skip, {});
    expect(await rosa.as.query(api.licence.freeKey.offer, {})).toMatchObject({ prompt: false });
  });
});

describe("Send Me a Free Key", () => {
  test("asks the licence service with this copy's id and address", async () => {
    const { rosa } = await copy();
    expect(
      await rosa.as.action(api.licence.freeKey.send, { email: " Rosa@Saltwater.test " }),
    ).toEqual({
      sentTo: "rosa@saltwater.test",
    });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe("https://license.takewon.com/licence/register");
    expect(calls[0]!.body).toMatchObject({
      email: "Rosa@Saltwater.test",
      copyUrl: "https://clips.saltwater.test",
      copyId: expect.stringMatching(/^copy_/),
    });
    expect(await rosa.as.query(api.licence.freeKey.offer, {})).toEqual({
      email: "rosa.diaz@example.test",
      prompt: false,
      sentTo: "rosa@saltwater.test",
    });
  });

  test("names the copy the same way every time", async () => {
    const { rosa } = await copy();
    process.env.TAKEWON_LICENSE_SERVICE_URL = "https://licence.example.test/";
    await rosa.as.action(api.licence.freeKey.send, { email: "rosa@saltwater.test" });
    await rosa.as.action(api.licence.freeKey.send, { email: "rosa@saltwater.test" });
    expect(calls[0]!.url).toBe("https://licence.example.test/licence/register");
    expect(calls[1]!.body.copyId).toBe(calls[0]!.body.copyId);
  });

  test("passes on the service's refusal in its own words", async () => {
    const { rosa } = await copy();
    reply = {
      status: 400,
      body: {
        outcome: "invalid",
        message: "Use an email address you keep: the key is sent there.",
      },
    };
    await expect(
      rosa.as.action(api.licence.freeKey.send, { email: "rosa@mailinator.com" }),
    ).rejects.toThrow(/Use an email address you keep/);
    expect(await rosa.as.query(api.licence.freeKey.offer, {})).toMatchObject({ prompt: true });
  });

  test("says so when the service can't be reached", async () => {
    const { rosa } = await copy();
    vi.stubGlobal("fetch", async () => {
      throw new TypeError("fetch failed");
    });
    await expect(
      rosa.as.action(api.licence.freeKey.send, { email: "rosa@saltwater.test" }),
    ).rejects.toThrow(/couldn't be reached/);
  });

  test("only the owner can ask", async () => {
    const { maya } = await copy();
    await expect(
      maya.as.action(api.licence.freeKey.send, { email: "maya@saltwater.test" }),
    ).rejects.toThrow(/Only the person/);
    expect(calls).toHaveLength(0);
  });
});
