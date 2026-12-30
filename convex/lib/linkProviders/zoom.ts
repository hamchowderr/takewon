import { address } from "./dropbox";
import { callbackAddress, type LinkedUser, type LinkProvider, ZOOM, ZOOM_ACCOUNT } from "./shared";

/** Who a Zoom token belongs to, as Zoom's /users/me says. */
export type ZoomMe = {
  id?: string;
  account_id?: string;
  email?: string;
  display_name?: string;
  first_name?: string;
  last_name?: string;
};

/** The name Settings shows for a Zoom account. */
export function zoomNameOf(me: ZoomMe): string {
  return (
    me.display_name ||
    [me.first_name, me.last_name].filter(Boolean).join(" ") ||
    me.email ||
    "Zoom account"
  );
}

/** Who a Zoom token belongs to. */
async function zoomUser(apiBase: string, accessToken: string): Promise<LinkedUser | null> {
  const response = await fetch(`${apiBase}/users/me`, {
    headers: { authorization: `Bearer ${accessToken}` },
  });
  if (!response.ok) return null;
  const me = (await response.json()) as ZoomMe;
  if (!me.id) return null;
  return { id: me.id, email: me.email, emailVerified: false, name: zoomNameOf(me) };
}

/**
 * One of the dashboard's two Zoom apps, when it is set up (`ZOOM_*` per person,
 * `ZOOM_ACCOUNT_*` for a whole account). Both send people back to the one address
 * registered with Zoom; the dashboard knows which app it was from a cookie set when the
 * member started (src/app/api/integrations/zoom). Zoom asks for the scopes set on the app
 * itself, so none are sent, and takes the app's id and secret as a Basic header.
 */
function zoomApp(
  env: Record<string, string | undefined>,
  wholeAccount: boolean,
): LinkProvider | null {
  const prefix = wholeAccount ? "ZOOM_ACCOUNT_" : "ZOOM_";
  const clientId = env[`${prefix}CLIENT_ID`]?.trim();
  const clientSecret = env[`${prefix}CLIENT_SECRET`]?.trim();
  if (!clientId || !clientSecret) return null;
  const oauthBase = address(env, "ZOOM_OAUTH_URL", "https://zoom.us");
  const apiBase = address(env, "ZOOM_API_URL", "https://api.zoom.us/v2");
  return {
    providerId: wholeAccount ? ZOOM_ACCOUNT : ZOOM,
    clientId,
    clientSecret,
    authorizationUrl: `${oauthBase}/oauth/authorize`,
    tokenUrl: `${oauthBase}/oauth/token`,
    redirectURI: callbackAddress("zoom", env),
    scopes: [],
    authentication: "basic",
    getUserInfo: (tokens: { accessToken?: string }) =>
      tokens.accessToken ? zoomUser(apiBase, tokens.accessToken) : Promise.resolve(null),
    disableSignUp: true,
  };
}

/** The Zoom apps set up on this deployment. */
export function zoomProviders(env: Record<string, string | undefined>): LinkProvider[] {
  return [zoomApp(env, false), zoomApp(env, true)].filter(
    (one): one is LinkProvider => one !== null,
  );
}
