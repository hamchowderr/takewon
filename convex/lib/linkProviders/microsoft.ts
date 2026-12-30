import { address } from "./dropbox";
import { callbackAddress, MICROSOFT, type LinkedUser, type LinkProvider } from "./shared";

/** Who a Microsoft token belongs to: Microsoft's own id for the account, address and name. */
async function microsoftUser(graph: string, accessToken: string): Promise<LinkedUser | null> {
  const response = await fetch(`${graph}/me`, {
    headers: { authorization: `Bearer ${accessToken}` },
  });
  if (!response.ok) return null;
  const me = (await response.json()) as {
    id?: string;
    displayName?: string;
    mail?: string | null;
    userPrincipalName?: string;
  };
  if (!me.id) return null;
  const email = me.mail || me.userPrincipalName || undefined;
  return {
    id: me.id,
    email,
    emailVerified: false,
    name: me.displayName || email || "Microsoft account",
  };
}

/**
 * Microsoft 365 recordings and OneDrive files, when the dashboard's Microsoft app is set
 * up (MICROSOFT_CLIENT_ID and MICROSOFT_CLIENT_SECRET). Each asks for its own scopes when
 * it links; Microsoft adds them to what the account already allowed, so one linked
 * account serves both. A renewal asks for everything the account holds, since Microsoft
 * otherwise renews only what the last sign-in asked for.
 */
export function microsoftProvider(env: Record<string, string | undefined>): LinkProvider | null {
  const id = env.MICROSOFT_CLIENT_ID?.trim();
  const secret = env.MICROSOFT_CLIENT_SECRET?.trim();
  if (!id || !secret) return null;
  const login = address(env, "MICROSOFT_LOGIN_URL", "https://login.microsoftonline.com/common");
  const graph = address(env, "MICROSOFT_GRAPH_URL", "https://graph.microsoft.com/v1.0");
  return {
    providerId: MICROSOFT,
    clientId: id,
    clientSecret: secret,
    authorizationUrl: `${login}/oauth2/v2.0/authorize`,
    tokenUrl: `${login}/oauth2/v2.0/token`,
    redirectURI: callbackAddress("microsoft", env),
    scopes: ["offline_access", "User.Read"],
    prompt: "select_account",
    renewWithScopes: true,
    getUserInfo: (tokens) =>
      tokens.accessToken ? microsoftUser(graph, tokens.accessToken) : Promise.resolve(null),
    disableSignUp: true,
  };
}
