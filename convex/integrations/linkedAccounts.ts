import { decryptOAuthToken, setTokenUtil } from "better-auth/oauth2";
import { v } from "convex/values";
import { ConnectedAccounts } from "convex-connected-accounts";
import { components } from "../_generated/api";
import { type ActionCtx, internalAction } from "../_generated/server";
import { createAuth } from "../auth";
import { authAccount } from "../lib/accountTokens";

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

/** A working access token for a linked account, renewed first when it runs low. */
export const accessToken = internalAction({
  args: { authAccountId: v.string() },
  handler: async (ctx, { authAccountId }): Promise<{ accessToken: string } | { lost: true }> => {
    const auth = createAuth(ctx);
    const context = await tokenContext(ctx);
    try {
      const token = await accounts.accessToken(ctx, authAccountId, {
        read: async () => {
          const row = await authAccount(ctx, authAccountId);
          if (!row?.accessToken) return null;
          return {
            accessToken: await decryptOAuthToken(row.accessToken, context),
            expiresAt: row.accessTokenExpiresAt ?? null,
            userId: row.userId,
          };
        },
        renew: async (current) => {
          const renewed = await auth.api.refreshToken({
            body: { accountId: authAccountId, userId: current.userId },
          });
          if (!renewed.accessToken) throw new Error("No access token");
          return {
            accessToken: renewed.accessToken,
            expiresAt: renewed.accessTokenExpiresAt?.getTime() ?? null,
            userId: current.userId,
          };
        },
      });
      return token ? { accessToken: token.accessToken } : { lost: true };
    } catch {
      // The service refused the renewal: the member connects the account again.
      return { lost: true };
    }
  },
});

/** A token encrypted the way Better Auth stores it, for moving tokens into its table. */
export async function storedToken(ctx: ActionCtx, plain: string): Promise<string> {
  return (await setTokenUtil(plain, await tokenContext(ctx))) as string;
}
