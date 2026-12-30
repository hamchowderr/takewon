import { components, internal } from "../_generated/api";
import type { ActionCtx } from "../_generated/server";

/**
 * Connected services' accounts on Better Auth: lookups, and the token read and renewal
 * that `integrations/linkedAccounts` does (it loads Better Auth, so it runs as its own
 * action and the modules here stay light).
 */

/** A Better Auth account row, as the adapter gives it. */
export type AuthAccount = {
  _id: string;
  userId: string;
  providerId: string;
  accountId: string;
  accessToken?: string | null;
  refreshToken?: string | null;
  accessTokenExpiresAt?: number | null;
  scope?: string | null;
  updatedAt: number;
};

/** The service no longer takes the account's sign-in: the member connects it again. */
export class SignInLostError extends Error {}

export async function authAccount(
  ctx: Pick<ActionCtx, "runQuery">,
  authAccountId: string,
): Promise<AuthAccount | null> {
  return (await ctx.runQuery(components.betterAuth.adapter.findOne, {
    model: "account",
    where: [{ field: "_id", value: authAccountId }],
  })) as AuthAccount | null;
}

/** The account the member linked most recently for a service, or null. */
export async function newestAccountOf(
  ctx: Pick<ActionCtx, "runQuery">,
  userId: string,
  providerId: string,
): Promise<AuthAccount | null> {
  const found = (await ctx.runQuery(components.betterAuth.adapter.findMany, {
    model: "account",
    where: [
      { field: "userId", value: userId },
      { field: "providerId", value: providerId },
    ],
    paginationOpts: { numItems: 50, cursor: null },
  })) as { page: AuthAccount[] };
  return found.page.reduce<AuthAccount | null>(
    (newest, one) => (!newest || one.updatedAt > newest.updatedAt ? one : newest),
    null,
  );
}

/** The service could not renew the sign-in just now; it is kept, and tried again later. */
export class RenewalFailedError extends Error {}

/**
 * A working access token for a linked account, renewed first when it has less than
 * `freshForMs` left (5 minutes when not given). Throws SignInLostError when the service
 * refused the sign-in, and RenewalFailedError when it could not be asked.
 */
export async function accessTokenOf(
  ctx: Pick<ActionCtx, "runAction">,
  authAccountId: string,
  freshForMs?: number,
): Promise<string> {
  const got = await ctx.runAction(internal.integrations.linkedAccounts.accessToken, {
    authAccountId,
    ...(freshForMs === undefined ? {} : { freshForMs }),
  });
  if ("lost" in got) throw new SignInLostError("The service no longer accepts this sign-in.");
  if ("failed" in got) {
    throw new RenewalFailedError("The service could not be reached. Try again in a few minutes.");
  }
  return got.accessToken;
}

/** Forgets a linked account. */
export async function forgetAccount(ctx: Pick<ActionCtx, "runMutation">, authAccountId: string) {
  await ctx.runMutation(components.betterAuth.adapter.deleteOne, {
    input: { model: "account", where: [{ field: "_id", value: authAccountId }] },
  });
}
