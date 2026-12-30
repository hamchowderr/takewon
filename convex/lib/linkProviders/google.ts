import { callbackAddress, GOOGLE_WORKSPACE, type LinkedUser, type LinkProvider } from "./shared";
import { googleUrls } from "../googleMeet";

/** Who a Google token belongs to: Google's own id ("sub"), address and name. */
async function googleUser(accessToken: string): Promise<LinkedUser | null> {
  const response = await fetch(googleUrls().userinfo, {
    headers: { authorization: `Bearer ${accessToken}` },
  });
  if (!response.ok) return null;
  const me = (await response.json()) as {
    sub?: string;
    email?: string;
    email_verified?: boolean;
    name?: string;
  };
  if (!me.sub) return null;
  return {
    id: me.sub,
    email: me.email,
    emailVerified: me.email_verified ?? false,
    name: me.name || me.email || "Google account",
  };
}

/**
 * Google Meet and Google Drive, when the dashboard's Google app is set up
 * (GOOGLE_MEET_CLIENT_ID and GOOGLE_MEET_CLIENT_SECRET). Each asks for its own scopes when
 * it links; Google adds them to what the account already granted, so one linked account
 * serves both. Offline with consent, so a refresh token comes back every time.
 */
export function googleWorkspaceProvider(
  env: Record<string, string | undefined>,
): LinkProvider | null {
  const id = env.GOOGLE_MEET_CLIENT_ID?.trim();
  const secret = env.GOOGLE_MEET_CLIENT_SECRET?.trim();
  if (!id || !secret) return null;
  const urls = googleUrls();
  return {
    providerId: GOOGLE_WORKSPACE,
    clientId: id,
    clientSecret: secret,
    authorizationUrl: urls.authorize,
    tokenUrl: urls.token,
    redirectURI: callbackAddress("google-meet", env),
    scopes: ["openid", "email", "profile"],
    accessType: "offline",
    prompt: "consent",
    authorizationUrlParams: { include_granted_scopes: "true" },
    getUserInfo: (tokens) =>
      tokens.accessToken ? googleUser(tokens.accessToken) : Promise.resolve(null),
    disableSignUp: true,
  };
}
