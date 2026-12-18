import { decryptSecret, encryptSecret } from "./crypto";
import { googleUrls } from "./googleMeet";

/**
 * Signing in to Google, shared by Google Meet and Google Drive. Both use the dashboard's
 * one Google app (GOOGLE_MEET_CLIENT_ID and GOOGLE_MEET_CLIENT_SECRET) and one return
 * address; each keeps its own connections table.
 */

export interface GoogleTokens {
  access_token: string;
  refresh_token?: string;
  expires_in: number;
  scope?: string;
}

/** Whether this dashboard has a Google app set up. */
export function googleReady(): boolean {
  return Boolean(process.env.GOOGLE_MEET_CLIENT_ID && process.env.GOOGLE_MEET_CLIENT_SECRET);
}

function clientFields() {
  return {
    client_id: process.env.GOOGLE_MEET_CLIENT_ID ?? "",
    client_secret: process.env.GOOGLE_MEET_CLIENT_SECRET ?? "",
  };
}

/** When an access token Google just gave runs out. */
export function expiresAtOf(token: Partial<GoogleTokens>): number {
  return Date.now() + (token.expires_in ?? 3600) * 1000;
}

/**
 * The Google sign-in page for `scopes`. It asks for a refresh token, so files keep coming
 * in with nobody signed in.
 */
export function googleAuthorizeUrl(scopes: readonly string[], state: string, redirectUri: string) {
  const url = new URL(googleUrls().authorize);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("client_id", process.env.GOOGLE_MEET_CLIENT_ID!);
  url.searchParams.set("redirect_uri", redirectUri);
  url.searchParams.set("scope", scopes.join(" "));
  url.searchParams.set("access_type", "offline");
  url.searchParams.set("prompt", "consent");
  url.searchParams.set("include_granted_scopes", "true");
  url.searchParams.set("state", state);
  return url.toString();
}

/** Tells Google to forget a sign-in. Never throws: the person can also remove the app. */
export async function revokeGoogleToken(tokenCipher: string): Promise<void> {
  try {
    const token = await decryptSecret(tokenCipher);
    await fetch(googleUrls().revoke, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ token }).toString(),
    });
  } catch {
    // The person can also remove the app from their Google account's settings.
  }
}

async function tokenRequest(fields: Record<string, string>): Promise<Response> {
  return await fetch(googleUrls().token, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ ...clientFields(), ...fields }).toString(),
  });
}

/** A Google account just signed in, with its tokens already encrypted. */
export type GoogleAccount = {
  googleUserId: string;
  googleEmail: string;
  name: string | undefined;
  accessTokenCipher: string;
  refreshTokenCipher: string;
  expiresAt: number;
};

/**
 * Trades a sign-in code for tokens and finds the account. "refused" when Google says no,
 * "missing_access" (and the sign-in is taken back) when the person unticked what
 * `granted` needs. Throws when Google cannot be reached.
 */
export async function finishGoogleSignIn(
  code: string,
  redirectUri: string,
  granted: (scope: string | undefined) => boolean,
): Promise<GoogleAccount | "refused" | "missing_access"> {
  const tokenResponse = await tokenRequest({
    grant_type: "authorization_code",
    code,
    redirect_uri: redirectUri,
  });
  if (!tokenResponse.ok) return "refused";
  const token = (await tokenResponse.json()) as Partial<GoogleTokens>;
  if (!token.access_token || !token.refresh_token) return "refused";
  const refreshTokenCipher = await encryptSecret(token.refresh_token);
  // Google lets people untick what the app asks for; without these it cannot work.
  if (!granted(token.scope)) {
    await revokeGoogleToken(refreshTokenCipher);
    return "missing_access";
  }
  const meResponse = await fetch(googleUrls().userinfo, {
    headers: { authorization: `Bearer ${token.access_token}` },
  });
  if (!meResponse.ok) return "refused";
  const me = (await meResponse.json()) as { sub?: string; email?: string; name?: string };
  if (!me.sub) return "refused";
  return {
    googleUserId: me.sub,
    googleEmail: me.email ?? "",
    name: me.name || me.email || undefined,
    accessTokenCipher: await encryptSecret(token.access_token),
    refreshTokenCipher,
    expiresAt: expiresAtOf(token),
  };
}

/** A stored Google sign-in: what `renewGoogleToken` reads. */
type StoredSignIn = { accessTokenCipher: string; refreshTokenCipher: string; expiresAt: number };

/**
 * A working access token for a stored sign-in, renewed when it has less than `freshFor`
 * left. Google keeps the same refresh token unless it sends a new one. `lost` runs when
 * Google refuses the sign-in (a 400 or 401: taken back or run out); `save` keeps new tokens.
 * Returns null when there is no working token.
 */
export async function renewGoogleToken(
  row: StoredSignIn,
  freshFor: number,
  on: {
    lost: () => Promise<unknown>;
    save: (tokens: {
      accessTokenCipher: string;
      refreshTokenCipher?: string;
      expiresAt: number;
    }) => Promise<unknown>;
  },
): Promise<string | null> {
  if (row.expiresAt - Date.now() > freshFor) return await decryptSecret(row.accessTokenCipher);
  const response = await tokenRequest({
    grant_type: "refresh_token",
    refresh_token: await decryptSecret(row.refreshTokenCipher),
  });
  const token = (response.ok ? await response.json() : {}) as Partial<GoogleTokens>;
  if (!token.access_token) {
    // Anything other than a 400 or 401 may pass, so the sign-in is kept.
    if (response.status === 400 || response.status === 401) await on.lost();
    return null;
  }
  await on.save({
    accessTokenCipher: await encryptSecret(token.access_token),
    ...(token.refresh_token
      ? { refreshTokenCipher: await encryptSecret(token.refresh_token) }
      : {}),
    expiresAt: expiresAtOf(token),
  });
  return token.access_token;
}
