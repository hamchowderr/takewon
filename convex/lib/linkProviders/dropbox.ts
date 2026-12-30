import { callbackAddress, DROPBOX, type LinkedUser, type LinkProvider } from "./shared";

/** What the dashboard asks Dropbox for: who you are, reading files, and adding files. */
export const DROPBOX_SCOPES = [
  "account_info.read",
  "files.metadata.read",
  "files.content.read",
  "files.content.write",
];

export function address(env: Record<string, string | undefined>, name: string, fallback: string) {
  return (env[name] ?? fallback).replace(/\/+$/, "");
}

/** Who a Dropbox token belongs to. */
async function dropboxUser(apiBase: string, accessToken: string): Promise<LinkedUser | null> {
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

/** Dropbox, when its app is set up (DROPBOX_APP_KEY and DROPBOX_APP_SECRET). */
export function dropboxProvider(env: Record<string, string | undefined>): LinkProvider | null {
  const key = env.DROPBOX_APP_KEY?.trim();
  const secret = env.DROPBOX_APP_SECRET?.trim();
  if (!key || !secret) return null;
  const authBase = address(env, "DROPBOX_AUTH_URL", "https://www.dropbox.com");
  const apiBase = address(env, "DROPBOX_API_URL", "https://api.dropboxapi.com");
  return {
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
  };
}
