import type { GenericActionCtx, GenericDataModel } from "convex/server";

import type { ComponentApi } from "../component/_generated/component.js";

type RunFunctions = Pick<GenericActionCtx<GenericDataModel>, "runMutation" | "runQuery">;

/** An access token and when it stops working (ms since 1970), or null when nobody said. */
export type Token = { accessToken: string; expiresAt: number | null };

export type TokenSteps<T extends Token> = {
  /** Reads the account's stored token, or null when the account is gone. */
  read: () => Promise<T | null>;
  /**
   * Renews the token with the provider and stores the new one; gives back what it stored.
   * Call `lease.stillHeld()` just before storing, and store nothing when it says no: the
   * renewal took longer than the lease and another call may be renewing in its place.
   */
  renew: (current: T, lease: Lease) => Promise<T>;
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

/** The renewing call's hold on the account. */
export type Lease = {
  /** Whether this call still holds the account, so its new token may be stored. */
  stillHeld: () => Promise<boolean>;
};

/**
 * Thrown when a renewal ran past its lease: another call may have renewed in the meantime,
 * so this call's token may already be stale. The caller should try again later.
 */
export class LeaseLost extends Error {
  constructor(key: string) {
    super(`The renewal of connected account ${key} ran past its lease.`);
    this.name = "LeaseLost";
  }
}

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
 *   renew: (current, lease) => ctx.runAction(internal.zoom.renewToken, { accountId }),
 * });
 * ```
 */
export class ConnectedAccounts {
  private readonly marginMs: number;
  /** How long one renewal may hold an account; a renewal should give up well before this. */
  readonly leaseMs: number;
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
    ctx: RunFunctions,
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
      if (taken.lease !== null) return await this.renewHeld(ctx, key, taken.lease, steps);
      if (Date.now() >= giveUpAt) {
        throw new Error(`Timed out waiting for another renewal of connected account ${key}.`);
      }
      await sleep(Math.min(this.pollMs, taken.heldForMs));
    }
  }

  /** Renews the token while this call holds the lease, then lets the lease go. */
  private async renewHeld<T extends Token>(
    ctx: RunFunctions,
    key: string,
    lease: string,
    steps: TokenSteps<T>,
  ): Promise<T | null> {
    const release = () => ctx.runMutation(this.component.lock.release, { key, lease });
    let outcome: { token: T | null; renewed: boolean };
    try {
      // Someone may have renewed between the read and the lease.
      const again = await steps.read();
      outcome =
        !again || this.fresh(again, Date.now(), steps.marginMs ?? this.marginMs)
          ? { token: again, renewed: false }
          : {
              token: await steps.renew(again, {
                stillHeld: () => ctx.runQuery(this.component.lock.holds, { key, lease }),
              }),
              renewed: true,
            };
    } catch (error) {
      await release();
      throw error;
    }
    // A lease that ran out and was taken means another call may have renewed too.
    if (!(await release()) && outcome.renewed) throw new LeaseLost(key);
    return outcome.token;
  }
}
