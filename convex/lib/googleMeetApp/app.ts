/** A Google sign-in started from Settings must come back within this long. */
/** An access token with less than this left is renewed before it is used. */
export const RENEW_MS = 5 * 60 * 1000;
/**
 * The toolkit may hold a job in its queue before it fetches the file, so the sign-in it is
 * handed must have most of Google's hour left.
 */
export const DOWNLOAD_FRESH_MS = 50 * 60 * 1000;
/** How many files each request to Drive asks for (Drive's most). */
export const DRIVE_PAGE = 100;
/** A scan of Drive stops after this many pages, so one request stays quick. */
export const SCAN_PAGES = 20;
/** Most recordings brought over in one press. */
export const BRING_MAX = 500;
/** How far back each automatic check looks; Meet can take a while to save a recording. */
export const CHECK_WINDOW_MS = 2 * 24 * 60 * 60 * 1000;

export const FALLBACK_TOPIC = "Google Meet meeting";

export function site(): string {
  return (process.env.CONVEX_SITE_URL ?? "").replace(/\/+$/, "");
}

/** Where Google sends people back to after they sign in. */
export function redirectUri(): string {
  return `${site()}/google-meet/callback`;
}

/** Back to Settings, saying how the Google sign-in went. */
export function settingsUrl(result: string): string {
  const base = (process.env.SITE_URL ?? "").replace(/\/+$/, "");
  return `${base}/settings/integrations/google-meet?meet=${encodeURIComponent(result)}`;
}
