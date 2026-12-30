# convex-connected-accounts

A [Convex](https://convex.dev) component that hands out connected accounts' access tokens
and renews each one once, however many calls find it expired at the same moment.

Providers such as Zoom and Microsoft replace the refresh token every time it is used. When
two calls renew the same token at once, the second one sends a refresh token that no longer
works and the account is signed out. This component gives one call at a time a lease to
renew; the others wait for the new token.

- Tokens are renewed a margin before they run out (5 minutes by default).
- A lease lasts 30 seconds by default, so a renewal that crashed holds nobody up for long.
- The component stores no tokens: you read and store them where they already live (Better
  Auth's `account` table, or your own table), and pass the two steps in.

## Install

```ts
// convex/convex.config.ts
import { defineApp } from "convex/server";
import connectedAccounts from "convex-connected-accounts/convex.config.js";

const app = defineApp();
app.use(connectedAccounts);
export default app;
```

## Use

```ts
import { ConnectedAccounts } from "convex-connected-accounts";
import { components, internal } from "./_generated/api";

const accounts = new ConnectedAccounts(components.connectedAccounts);

// In an action:
const token = await accounts.accessToken(ctx, accountId, {
  read: () => ctx.runQuery(internal.zoom.storedToken, { accountId }),
  renew: () => ctx.runAction(internal.zoom.renewToken, { accountId }),
});
```

`read` gives back `{ accessToken, expiresAt }` (milliseconds, or null for a token that does
not run out) or null when the account is gone. `renew` renews with the provider, stores the
new token and gives it back. Its second argument has `stillHeld()`: check it just before
storing, and store nothing when it is false. Give the provider's answer a time limit well
under `leaseMs` (default 30 seconds). A renewal that ran past its lease throws `LeaseLost`,
since another call may have renewed in its place; try again later. Options: `marginMs`,
`leaseMs`, `pollMs`.

## Testing

```ts
import connectedAccounts from "convex-connected-accounts/test";

const t = convexTest(schema, modules);
connectedAccounts.register(t);
```
