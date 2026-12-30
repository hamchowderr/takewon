// What every connected service's Better Auth provider shares.

/** The Better Auth provider id of each connected service. */
export const DROPBOX = "dropbox";
/** Google Meet and Google Drive: one Google app, one linked account per Google login. */
export const GOOGLE_WORKSPACE = "google-workspace";
/** Microsoft 365 recordings and OneDrive files: one Microsoft app, one linked account each. */
export const MICROSOFT = "microsoft";

/** Zoom, per person: a member's own meetings, through the dashboard's first Zoom app. */
export const ZOOM = "zoom";
/** Zoom, a whole account: every host's meetings, through the admin-managed Zoom app. */
export const ZOOM_ACCOUNT = "zoom-account";

/** Providers that only link to an account, never sign in. */
export const CONNECTION_PROVIDERS: readonly string[] = [
  DROPBOX,
  GOOGLE_WORKSPACE,
  MICROSOFT,
  ZOOM,
  ZOOM_ACCOUNT,
];

export function convexSite(env: Record<string, string | undefined>): string {
  return (env.CONVEX_SITE_URL ?? "").replace(/\/+$/, "");
}

/** The callback address registered with a service, which Better Auth sends it. */
export function callbackAddress(
  service: "dropbox" | "google-meet" | "microsoft" | "zoom",
  env: Record<string, string | undefined> = process.env,
): string {
  return `${convexSite(env)}/${service}/callback`;
}

/** One connected service's generic OAuth settings, as Better Auth takes them. */
export type LinkProvider = {
  providerId: string;
  clientId: string;
  clientSecret: string;
  authorizationUrl: string;
  tokenUrl: string;
  redirectURI: string;
  scopes: string[];
  accessType?: "offline";
  prompt?: "consent" | "select_account";
  /** How the token address takes the app's id and secret: "basic" sends them as a header. */
  authentication?: "basic";
  /** Renewals ask again for every scope the account holds (Microsoft needs this). */
  renewWithScopes?: true;
  authorizationUrlParams?: Record<string, string>;
  getUserInfo: (tokens: { accessToken?: string }) => Promise<LinkedUser | null>;
  disableSignUp: true;
};

/** Who a token belongs to, as Better Auth keeps it on the account. */
export type LinkedUser = { id: string; email?: string; emailVerified: boolean; name: string };
