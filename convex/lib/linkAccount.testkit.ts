// Shared by the tests of services a member links through Better Auth: the Connect button
// (Better Auth's /link-social), the service sending the browser back, and the linked
// account rows. Not a function module: the dotted name keeps it out of deploys.
import { makeSignature } from "better-auth/crypto";
import { expect } from "vitest";
import { components } from "../_generated/api";
import { storedToken } from "../integrations/linkedAccounts";
import type { backend } from "../test.setup";

type Backend = ReturnType<typeof backend>;
type Person = { id: string };

export const DASHBOARD = "http://localhost:3000";

/** The signed session cookie the person's browser sends (addPerson's session). */
export async function sessionCookie(person: Person) {
  const token = `token-${person.id}`;
  const signature = await makeSignature(token, process.env.BETTER_AUTH_SECRET!);
  return `better-auth.session_token=${encodeURIComponent(`${token}.${signature}`)}`;
}

/** The cookies a response sets, as a Cookie header adds them. */
function cookiesSet(response: Response): string[] {
  return response.headers
    .getSetCookie()
    .map((one) => one.split(";")[0])
    .filter((pair) => !pair.endsWith("="));
}

/** A link begun from Settings: the service's sign-in page and the browser's cookies. */
export type Begun = { url: string; cookie: string };

/** Settings' Connect button: Better Auth starts linking the service to the person. */
export async function beginLink(
  t: Backend,
  person: Person,
  link: { provider: string; page: string; param: string; scopes?: string[] },
): Promise<Begun> {
  const session = await sessionCookie(person);
  const response = await t.fetch("/api/auth/link-social", {
    method: "POST",
    headers: { cookie: session, "content-type": "application/json", origin: DASHBOARD },
    body: JSON.stringify({
      provider: link.provider,
      callbackURL: `${link.page}?${link.param}=linked`,
      errorCallbackURL: `${link.page}?${link.param}=refused`,
      ...(link.scopes ? { scopes: link.scopes } : {}),
      disableRedirect: true,
    }),
  });
  expect(response.status).toBe(200);
  const { url } = (await response.json()) as { url: string };
  return { url, cookie: [session, ...cookiesSet(response)].join("; ") };
}

/**
 * The service sends the browser back to its registered address, which hands it to Better
 * Auth on the dashboard. Gives the result Settings is sent back with: "linked", "refused",
 * or null for Better Auth's own error page.
 */
export async function followBack(
  t: Backend,
  begun: Begun,
  back: { path: string; provider: string; param: string; query: string },
): Promise<string | null> {
  const state = new URL(begun.url).searchParams.get("state");
  const bounced = await t.fetch(`${back.path}?${back.query}&state=${state}`, { method: "GET" });
  expect(bounced.status).toBe(302);
  const onward = new URL(bounced.headers.get("location") ?? "");
  expect(onward.origin + onward.pathname).toBe(`${DASHBOARD}/api/auth/callback/${back.provider}`);
  const answer = await t.fetch(onward.pathname + onward.search, {
    method: "GET",
    headers: { cookie: begun.cookie },
  });
  expect(answer.status).toBe(302);
  return new URL(answer.headers.get("location") ?? "", DASHBOARD).searchParams.get(back.param);
}

/** A Better Auth account row, as the tests read it. */
export type LinkedRow = {
  _id: string;
  userId: string;
  accountId: string;
  accessToken: string;
  refreshToken: string;
  scope?: string;
};

/** The Better Auth account rows linked for a service. */
export const linkedAccounts = (t: Backend, providerId: string) =>
  t.run(async (ctx) => {
    const found = (await ctx.runQuery(components.betterAuth.adapter.findMany, {
      model: "account",
      where: [{ field: "providerId", value: providerId }],
      paginationOpts: { numItems: 50, cursor: null },
    })) as { page: LinkedRow[] };
    return found.page;
  });

/** Makes every linked account's access token for a service run out `at` (now when not given). */
export async function expireLinked(t: Backend, providerId: string, at = Date.now()) {
  for (const one of await linkedAccounts(t, providerId)) {
    await t.run((ctx) =>
      ctx.runMutation(components.betterAuth.adapter.updateOne, {
        input: {
          model: "account",
          where: [{ field: "_id", value: one._id }],
          update: { accessTokenExpiresAt: at },
        },
      }),
    );
  }
}

/**
 * A Better Auth account linked earlier, with its tokens stored the way Better Auth stores
 * them, for tests that start from a connection already in place. Gives the account's id.
 */
export async function addLinked(
  t: Backend,
  account: {
    userId: string;
    providerId: string;
    accountId: string;
    accessToken: string;
    refreshToken: string;
    scope: string;
    accessTokenExpiresAt?: number;
  },
): Promise<string> {
  return await t.run(async (ctx) => {
    const now = Date.now();
    const created = (await ctx.runMutation(components.betterAuth.adapter.create, {
      input: {
        model: "account",
        data: {
          ...account,
          accessToken: await storedToken(ctx as never, account.accessToken),
          refreshToken: await storedToken(ctx as never, account.refreshToken),
          accessTokenExpiresAt: account.accessTokenExpiresAt ?? now + 3_600_000,
          createdAt: now,
          updatedAt: now,
        },
      },
    })) as { _id: string };
    return created._id;
  });
}
