import type { GenericActionCtx, GenericDataModel } from "convex/server";

import type { ComponentApi } from "../component/_generated/component.js";

type RunMutation = Pick<GenericActionCtx<GenericDataModel>, "runMutation">;

/** An access token and when it stops working (ms since 1970), or null when nobody said. */
export type Token = { accessToken: string; expiresAt: number | null };

export type TokenSteps<T extends Token> = {
  /** Reads the account's stored token, or null when the account is gone. */
  read: () => Promise<T | null>;
  /** Renews the token with the provider and stores the new one; gives back what it stored. */
  renew: (current: T) => Promise<T>;
  /** Renew when less than this is left, for this call only. Defaults to the client's margin. */
  marginMs?: number;
};

export type Options = {
  /** Renew a token this long before it runs out. Default 5 minutes. */
  marginMs?: number;
  /** How long one renewal may hold the account before another call may take over. Default 30 seconds. */
  leaseMs?: number;
  /** How often a waiting call looks for the new token. Default 250 ms. */
  pollMs?: number;
};

const sleep = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

/**
 * Hands out connected accounts' access tokens and renews each one once, however many calls
 * find it expired at the same moment. Providers such as Zoom and Microsoft replace the
 * refresh token on every renewal, so a second renewal racing the first would use a refresh
 * token that no longer works and leave the account signed out.
 *
 * ```ts
 * const accounts = new ConnectedAccounts(components.connectedAccounts);
 * const token = await accounts.accessToken(ctx, accountId, {
 *   read: () => ctx.runQuery(internal.zoom.storedToken, { accountId }),
 *   renew: (current) => ctx.runAction(internal.zoom.renewToken, { accountId }),
 * });
 * ```
 */
export class ConnectedAccounts {
  private readonly marginMs: number;
  private readonly leaseMs: number;
  private readonly pollMs: number;

  constructor(
    public readonly component: ComponentApi,
    options: Options = {},
  ) {
    this.marginMs = options.marginMs ?? 5 * 60_000;
    this.leaseMs = options.leaseMs ?? 30_000;
    this.pollMs = options.pollMs ?? 250;
  }

  /** Whether a token still has more than the margin left. */
  fresh(token: Token, now = Date.now(), marginMs = this.marginMs): boolean {
    return token.expiresAt === null || token.expiresAt - now > marginMs;
  }

  /**
   * The account's token, renewed first when it is about to run out. Only one call renews
   * at a time: the others wait for its new token. Null when the account is gone.
   * `steps.marginMs` overrides the margin for this call, for a token handed to work that
   * may wait before it uses it.
   */
  async accessToken<T extends Token>(
    ctx: RunMutation,
    key: string,
    steps: TokenSteps<T>,
  ): Promise<T | null> {
    // A renewal holds the lease for at most leaseMs, so waiting twice that long means the
    // holder died and its lease has been free to take for a while.
    const giveUpAt = Date.now() + 2 * this.leaseMs + this.pollMs;
    const fresh = (token: T) => this.fresh(token, Date.now(), steps.marginMs ?? this.marginMs);
    for (;;) {
      const current = await steps.read();
      if (!current || fresh(current)) return current;
      const taken = await ctx.runMutation(this.component.lock.acquire, {
        key,
        leaseMs: this.leaseMs,
      });
      if (taken.lease !== null) {
        try {
          // Someone may have renewed between the read and the lease.
          const again = await steps.read();
          if (!again || fresh(again)) return again;
          return await steps.renew(again);
        } finally {
          await ctx.runMutation(this.component.lock.release, { key, lease: taken.lease });
        }
      }
      if (Date.now() >= giveUpAt) {
        throw new Error(`Timed out waiting for another renewal of connected account ${key}.`);
      }
      await sleep(Math.min(this.pollMs, taken.heldForMs));
    }
  }
}
