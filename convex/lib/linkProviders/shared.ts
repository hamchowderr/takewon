// What every connected service's Better Auth provider shares.

/** The Better Auth provider id of each connected service. */
export const DROPBOX = "dropbox";
/** Google Meet and Google Drive: one Google app, one linked account per Google login. */
export const GOOGLE_WORKSPACE = "google-workspace";

/** Providers that only link to an account, never sign in. */
export const CONNECTION_PROVIDERS: readonly string[] = [DROPBOX, GOOGLE_WORKSPACE];

export function convexSite(env: Record<string, string | undefined>): string {
  return (env.CONVEX_SITE_URL ?? "").replace(/\/+$/, "");
}

/** The callback address registered with a service, which Better Auth sends it. */
export function callbackAddress(
  service: "dropbox" | "google-meet",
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
  prompt?: "consent";
  authorizationUrlParams?: Record<string, string>;
  getUserInfo: (tokens: { accessToken?: string }) => Promise<LinkedUser | null>;
  disableSignUp: true;
};

/** Who a token belongs to, as Better Auth keeps it on the account. */
export type LinkedUser = { id: string; email?: string; emailVerified: boolean; name: string };
