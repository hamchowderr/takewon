import { getEdition } from "../edition";

/** What a Teams link sign-in asks for: only who you are and your organization. */
export const TEAMS_SIGN_IN_SCOPES = "openid profile User.Read";
/** Sign-ins for Teams carry this before their nonce, so /microsoft/callback can tell. */
export const TEAMS_STATE_PREFIX = "teams.";

export type Kind = "organization" | "person";

export function microsoftLogin(): string {
  return (process.env.MICROSOFT_LOGIN_URL ?? "https://login.microsoftonline.com/common").replace(
    /\/+$/,
    "",
  );
}

export function graphBase(): string {
  return (process.env.MICROSOFT_GRAPH_URL ?? "https://graph.microsoft.com/v1.0").replace(
    /\/+$/,
    "",
  );
}

/** Where the bot gets its own token: Microsoft's sign-in for apps. */
export function botLogin(): string {
  return (process.env.TEAMS_LOGIN_URL ?? "https://login.microsoftonline.com").replace(/\/+$/, "");
}

export function redirectUri(): string {
  return `${(process.env.CONVEX_SITE_URL ?? "").replace(/\/+$/, "")}/microsoft/callback`;
}

export function site(): string {
  return (process.env.SITE_URL ?? "").replace(/\/+$/, "");
}

/** Whether people can sign in with Microsoft here. */
export function signInReady(): boolean {
  return Boolean(process.env.MICROSOFT_CLIENT_ID && process.env.MICROSOFT_CLIENT_SECRET);
}

/** Whether this dashboard has a Teams bot set up. */
export function botReady(): boolean {
  return Boolean(process.env.TEAMS_APP_ID && process.env.TEAMS_APP_PASSWORD);
}

/** Back to Settings, saying how the Microsoft sign-in went. */
export function settingsUrl(result: string): string {
  return `${site()}/settings/integrations/teams?teams=${encodeURIComponent(result)}`;
}

/** Where a team downloads the dashboard's Teams app to upload to its Teams. */
export function appPackageUrl(): string {
  return `${(process.env.CONVEX_SITE_URL ?? "").replace(/\/+$/, "")}/teams/app.zip`;
}

/**
 * How a team adds the app to Teams. The hosted app installs from takewon's Teams Store
 * listing, one click like the other chat apps: TEAMS_STORE_URL, set once Microsoft lists it
 * (null until then). A self-hoster runs their own bot, which Microsoft only lets them add by
 * uploading its app file.
 */
export function teamsInstall():
  { kind: "store"; storeUrl: string | null } | { kind: "upload"; appPackageUrl: string } {
  if (getEdition() === "hosted") {
    return { kind: "store", storeUrl: process.env.TEAMS_STORE_URL?.trim() || null };
  }
  return { kind: "upload", appPackageUrl: appPackageUrl() };
}

/** The organization ("tid") a Microsoft id token names, read from its middle part. */
export function tenantOfIdToken(idToken: string | undefined): string | null {
  const middle = idToken?.split(".")[1];
  if (!middle) return null;
  try {
    const claims = JSON.parse(atob(middle.replace(/-/g, "+").replace(/_/g, "/"))) as {
      tid?: unknown;
    };
    return typeof claims.tid === "string" ? claims.tid : null;
  } catch {
    return null;
  }
}

/** A personal Microsoft account's organization: those accounts cannot use Teams bots here. */
export const PERSONAL_TENANT = "9188040d-6c67-4c5b-b112-36a304b66dad";

/**
 * Teams' own address for starting a chat when no message has told us one. Microsoft asks
 * that the address from an incoming message is used whenever there is one; this is only
 * for a member who has never written to the bot. TEAMS_SERVICE_URL sets it for a
 * government cloud.
 */
export function globalServiceUrl(): string {
  return process.env.TEAMS_SERVICE_URL?.trim() || "https://smba.trafficmanager.net/teams/";
}

/** Markdown special characters taken literally, so a name cannot change the message. */
export function plain(text: string): string {
  return text.replace(/([\\`*_[\]<>#|])/g, "\\$1");
}
