import { decryptOAuthToken, refreshAccessToken, setTokenUtil } from "better-auth/oauth2";
import { v } from "convex/values";
import { ConnectedAccounts } from "convex-connected-accounts";
import { components } from "../_generated/api";
import { type ActionCtx, internalAction } from "../_generated/server";
import { createAuth } from "../auth";
import { authAccount, type AuthAccount } from "../lib/accountTokens";
import { connectionProviders } from "../lib/connectionProviders";

/**
 * The one place connected services' tokens are read and renewed through Better Auth.
 * Each token lives on the member's Better Auth account (the `account` table, encrypted
 * with the auth secret) and is renewed inside the connected-accounts component's lease,
 * so two calls that find it expired at once renew it once: Zoom and Microsoft replace the
 * refresh token on every renewal, so a second renewal would sign the account out.
 * Kept in its own module so the modules that call it don't load Better Auth.
 */

const accounts = new ConnectedAccounts(components.connectedAccounts);

/** Better Auth's context, as its token helpers take it (they read the options and secret). */
type TokenContext = Parameters<typeof decryptOAuthToken>[1];

async function tokenContext(ctx: ActionCtx): Promise<TokenContext> {
  return (await createAuth(ctx).$context) as unknown as TokenContext;
}

/** Raised inside the lease when the service answered a renewal 400 or 401. */
class RenewalRefused extends Error {}

/** The provider's own scopes and the account's (stored comma-separated), space-separated. */
function scopeList(own: string[], stored: string): string {
  return [...new Set([...own, ...stored.split(/[\s,]+/).filter(Boolean)])].join(" ");
}

/**
 * The scopes a renewal asks for again, for services that want them (Microsoft): the
 * provider's own and every one the account was granted.
 */
function renewalScope(
  provider: { scopes: string[]; renewWithScopes?: true },
  row: AuthAccount,
): { extraParams?: Record<string, string> } {
  if (!provider.renewWithScopes || !row.scope) return {};
  return { extraParams: { scope: scopeList(provider.scopes, row.scope) } };
}

/** The new tokens as the account row stores them, encrypted. */
async function storedTokens(
  tokens: {
    accessToken: string;
    refreshToken?: string;
    accessTokenExpiresAt?: Date;
    refreshTokenExpiresAt?: Date;
  },
  context: TokenContext,
) {
  return {
    accessToken: await setTokenUtil(tokens.accessToken, context),
    ...(tokens.refreshToken
      ? { refreshToken: await setTokenUtil(tokens.refreshToken, context) }
      : {}),
    accessTokenExpiresAt: tokens.accessTokenExpiresAt,
    ...(tokens.refreshTokenExpiresAt
      ? { refreshTokenExpiresAt: tokens.refreshTokenExpiresAt }
      : {}),
  };
}

/**
 * Asks the service for a new access token with Better Auth's own `refreshAccessToken`,
 * and saves it on the account the way Better Auth's /refresh-token does (same encryption,
 * same adapter). Not /refresh-token itself: it answers every failure with one message,
 * so a refused sign-in (400 or 401, such as invalid_grant) could not be told from a
 * service that is down. A refusal raises RenewalRefused; anything else is thrown as is.
 */
async function renewAccount(ctx: ActionCtx, row: AuthAccount, context: TokenContext) {
  const provider = connectionProviders().find((one) => one.providerId === row.providerId);
  if (!provider || !row.refreshToken) throw new RenewalRefused("Nothing to renew with.");
  let tokens: Awaited<ReturnType<typeof refreshAccessToken>>;
  try {
    tokens = await refreshAccessToken({
      refreshToken: await decryptOAuthToken(row.refreshToken, context),
      options: { clientId: provider.clientId, clientSecret: provider.clientSecret },
      tokenEndpoint: provider.tokenUrl,
      ...(provider.authentication ? { authentication: provider.authentication } : {}),
      ...renewalScope(provider, row),
    });
  } catch (error) {
    const status = (error as { status?: unknown } | null)?.status;
    if (status === 400 || status === 401) throw new RenewalRefused("The service refused.");
    throw error;
  }
  // Better Auth's helper already throws for an answer without one; this tells TypeScript.
  if (!tokens.accessToken) throw new Error("No access token came back.");
  const internalAdapter = (await createAuth(ctx).$context).internalAdapter;
  const accessToken = tokens.accessToken;
  await internalAdapter.updateAccount(
    row._id,
    await storedTokens({ ...tokens, accessToken }, context),
  );
  return { ...tokens, accessToken: tokens.accessToken };
}

/**
 * A working access token for a linked account, renewed first when it has less than
 * `freshForMs` left. `lost`: the service refused the sign-in (the member connects again).
 * `failed`: it could not be renewed just now (the service is down or did not answer).
 */
export const accessToken = internalAction({
  args: { authAccountId: v.string(), freshForMs: v.optional(v.number()) },
  handler: async (
    ctx,
    { authAccountId, freshForMs },
  ): Promise<{ accessToken: string } | { lost: true } | { failed: true }> => {
    const context = await tokenContext(ctx);
    try {
      const token = await accounts.accessToken(ctx, authAccountId, {
        marginMs: freshForMs,
        read: async () => {
          const row = await authAccount(ctx, authAccountId);
          if (!row?.accessToken) return null;
          return {
            accessToken: await decryptOAuthToken(row.accessToken, context),
            expiresAt: row.accessTokenExpiresAt ?? null,
            row,
          };
        },
        renew: async (current) => {
          const renewed = await renewAccount(ctx, current.row, context);
          return {
            accessToken: renewed.accessToken,
            expiresAt: renewed.accessTokenExpiresAt?.getTime() ?? null,
            row: current.row,
          };
        },
      });
      return token ? { accessToken: token.accessToken } : { lost: true };
    } catch (error) {
      return error instanceof RenewalRefused ? { lost: true } : { failed: true };
    }
  },
});

/** A token encrypted the way Better Auth stores it (tests start from accounts already linked). */
export async function storedToken(ctx: ActionCtx, plain: string): Promise<string> {
  return (await setTokenUtil(plain, await tokenContext(ctx))) as string;
}
