import { APIError } from "better-auth/api";

// The services a member connects from Settings (Dropbox and, as they move over, the
// rest), as Better Auth providers. A member links one to their own account with
// linkSocial; nobody signs in with them. Each keeps the callback address already
// registered with the service, on CONVEX_SITE_URL, which sends the browser on to Better
// Auth's own callback on the dashboard (lib/routes/connections.ts), where its state
// cookie is.

/** The Better Auth provider id of each connected service. */
export const DROPBOX = "dropbox";

/** Providers that only link to an account, never sign in. */
export const CONNECTION_PROVIDERS: readonly string[] = [DROPBOX];

/** What the dashboard asks Dropbox for: who you are, reading files, and adding files. */
export const DROPBOX_SCOPES = [
  "account_info.read",
  "files.metadata.read",
  "files.content.read",
  "files.content.write",
];

function convexSite(env: Record<string, string | undefined>): string {
  return (env.CONVEX_SITE_URL ?? "").replace(/\/+$/, "");
}

/** The callback address registered with a service, which Better Auth sends it. */
export function callbackAddress(
  service: "dropbox",
  env: Record<string, string | undefined> = process.env,
): string {
  return `${convexSite(env)}/${service}/callback`;
}

/**
 * Better Auth's account options for them. Tokens are stored encrypted with the auth
 * secret. A member's Dropbox or Zoom often uses another address than their sign-in, and
 * not every service confirms addresses, so linking takes any address from these
 * providers; signing in with them is refused (refuseConnectionSignIn).
 */
export const connectionAccounts = {
  encryptOAuthTokens: true,
  accountLinking: {
    allowDifferentEmails: true,
    trustedProviders: [...CONNECTION_PROVIDERS],
  },
};

function address(env: Record<string, string | undefined>, name: string, fallback: string) {
  return (env[name] ?? fallback).replace(/\/+$/, "");
}

/** Who a Dropbox token belongs to, as Better Auth keeps it on the account. */
async function dropboxUser(apiBase: string, accessToken: string) {
  const response = await fetch(`${apiBase}/2/users/get_current_account`, {
    method: "POST",
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!response.ok) return null;
  const me = (await response.json()) as {
    account_id: string;
    email?: string;
    email_verified?: boolean;
    name?: { display_name?: string };
  };
  return {
    id: me.account_id,
    email: me.email,
    emailVerified: me.email_verified ?? false,
    name: me.name?.display_name ?? me.email ?? "Dropbox",
  };
}

/**
 * The connected services set up on this deployment, as Better Auth generic OAuth
 * providers. Generic rather than the built-in Dropbox provider, whose addresses are
 * fixed: here they follow DROPBOX_AUTH_URL and DROPBOX_API_URL, so the browser tests
 * reach a stand-in Dropbox.
 */
export function connectionProviders(env: Record<string, string | undefined> = process.env) {
  const key = env.DROPBOX_APP_KEY?.trim();
  const secret = env.DROPBOX_APP_SECRET?.trim();
  if (!key || !secret) return [];
  const authBase = address(env, "DROPBOX_AUTH_URL", "https://www.dropbox.com");
  const apiBase = address(env, "DROPBOX_API_URL", "https://api.dropboxapi.com");
  return [
    {
      providerId: DROPBOX,
      clientId: key,
      clientSecret: secret,
      authorizationUrl: `${authBase}/oauth2/authorize`,
      tokenUrl: `${apiBase}/oauth2/token`,
      redirectURI: callbackAddress("dropbox", env),
      scopes: DROPBOX_SCOPES,
      // Offline: a refresh token, so files keep coming in with nobody signed in.
      authorizationUrlParams: { token_access_type: "offline" },
      getUserInfo: (tokens: { accessToken?: string }) =>
        tokens.accessToken ? dropboxUser(apiBase, tokens.accessToken) : Promise.resolve(null),
      disableSignUp: true,
    },
  ];
}

/**
 * Refuses signing in with a connected service: they are linked to an account that is
 * already signed in, from Settings. Signing in with one could reach an existing account
 * by its email, which these services do not all confirm.
 */
export function refuseConnectionSignIn(path: string | undefined, body: unknown): void {
  if (path !== "/sign-in/social" && path !== "/sign-in/oauth2") return;
  const asked = body as { provider?: unknown; providerId?: unknown } | undefined;
  const provider = asked?.provider ?? asked?.providerId;
  if (typeof provider === "string" && CONNECTION_PROVIDERS.includes(provider)) {
    throw new APIError("BAD_REQUEST", {
      message: "Connect this in Settings > Integrations once you are signed in.",
    });
  }
}

/**
 * Refuses Better Auth's own token endpoints for connected services' accounts. Their tokens
 * are renewed only inside the connected-accounts lease (integrations/linkedAccounts.ts):
 * /get-access-token, /refresh-token and /account-info renew on their own, which would race
 * it, and Zoom and Microsoft replace the refresh token on every renewal, so the loser
 * signs the account out. The account is named by its Better Auth id; `providerOf` looks
 * up whose it is.
 */
export async function refuseOwnRenewal(
  path: string | undefined,
  selection: unknown,
  providerOf: (accountId: string) => Promise<string | null>,
): Promise<void> {
  if (path !== "/refresh-token" && path !== "/get-access-token" && path !== "/account-info") {
    return;
  }
  const accountId = (selection as { accountId?: unknown } | undefined)?.accountId;
  if (typeof accountId !== "string") return;
  const provider = await providerOf(accountId);
  if (provider && CONNECTION_PROVIDERS.includes(provider)) {
    throw new APIError("BAD_REQUEST", {
      message: "This connection's sign-in is renewed by takewon, not on request.",
    });
  }
}

/**
 * Leaves connected services out of the person's own list of sign-in accounts (Settings >
 * Security), where unlinking one would break the team connection that uses it. They are
 * disconnected from Settings > Integrations instead.
 */
export function withoutConnections(path: string | undefined, returned: unknown): unknown[] | null {
  if (path !== "/list-accounts" || !Array.isArray(returned)) return null;
  return returned.filter(
    (one: { providerId?: unknown }) =>
      typeof one?.providerId !== "string" || !CONNECTION_PROVIDERS.includes(one.providerId),
  );
}
