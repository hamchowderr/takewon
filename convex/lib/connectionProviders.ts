import { APIError } from "better-auth/api";
import { dropboxProvider } from "./linkProviders/dropbox";
import { CONNECTION_PROVIDERS, type LinkProvider } from "./linkProviders/shared";
import { googleWorkspaceProvider } from "./linkProviders/google";
import { microsoftProvider } from "./linkProviders/microsoft";
import { zoomProviders } from "./linkProviders/zoom";

// The services a member connects from Settings (Dropbox, Google, Microsoft, Zoom and, as
// they move over, the rest), as Better Auth providers. A member links one to their own account with
// linkSocial; nobody signs in with them. Each keeps the callback address already
// registered with the service, on CONVEX_SITE_URL, which sends the browser on to Better
// Auth's own callback on the dashboard (lib/routes/connections.ts), where its state
// cookie is.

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

/**
 * The connected services set up on this deployment, as Better Auth generic OAuth
 * providers. Generic rather than Better Auth's built-in providers, whose addresses are
 * fixed: here they follow each service's *_URL settings, so the browser tests reach
 * stand-ins.
 */
export function connectionProviders(
  env: Record<string, string | undefined> = process.env,
): LinkProvider[] {
  return [
    dropboxProvider(env),
    googleWorkspaceProvider(env),
    microsoftProvider(env),
    ...zoomProviders(env),
  ].filter((one): one is LinkProvider => one !== null);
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
