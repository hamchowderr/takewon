/**
 * Zoom has two apps that share one registered return address (/zoom/callback on the Convex
 * site): one for a member's own Zoom and one for a whole Zoom account. Each is its own
 * Better Auth provider. Starting a link sets this short-lived cookie on the dashboard, so
 * the return route (src/app/api/integrations/zoom/return) knows which provider to hand
 * Zoom's answer to.
 */
export const ZOOM_APP_COOKIE = "takewon_zoom_app";

/** The Better Auth providers for the two Zoom apps (convex/lib/linkProviders/zoom.ts). */
export type ZoomApp = "zoom" | "zoom-account";

/** Where Settings shows the Zoom card, and the result each app comes back with. */
export const ZOOM_PAGE = "/settings/integrations/zoom";
export const resultParamOf = (app: ZoomApp) => (app === "zoom-account" ? "zoomAccount" : "zoom");

/** The app a cookie value names, or null when it names neither. */
export function zoomAppOf(value: string | undefined | null): ZoomApp | null {
  return value === "zoom" || value === "zoom-account" ? value : null;
}

const COOKIE_PATH = "/api/integrations/zoom";

/** Sets the cookie for ten minutes, as long as Better Auth keeps the sign-in's state. */
export function zoomAppCookie(app: ZoomApp, secure: boolean): string {
  return [
    `${ZOOM_APP_COOKIE}=${app}`,
    `Path=${COOKIE_PATH}`,
    "Max-Age=600",
    "HttpOnly",
    "SameSite=Lax",
    ...(secure ? ["Secure"] : []),
  ].join("; ");
}

/** Clears the cookie once the return route has read it. */
export function clearZoomAppCookie(secure: boolean): string {
  return [
    `${ZOOM_APP_COOKIE}=`,
    `Path=${COOKIE_PATH}`,
    "Max-Age=0",
    "HttpOnly",
    "SameSite=Lax",
    ...(secure ? ["Secure"] : []),
  ].join("; ");
}

/** The cookie's value in a request's Cookie header. */
export function cookieValue(header: string | null, name: string): string | null {
  for (const pair of (header ?? "").split(";")) {
    const [key, ...rest] = pair.trim().split("=");
    if (key === name) return rest.join("=");
  }
  return null;
}

/** Settings' Connect button: starts the link and gives Zoom's sign-in address. */
export async function startZoomLink(wholeAccount: boolean): Promise<string> {
  const answer = await fetch("/api/integrations/zoom/start", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(wholeAccount ? { wholeAccount: true } : {}),
  });
  const data = (await answer.json().catch(() => null)) as { url?: string } | null;
  if (!answer.ok || !data?.url) throw new Error("No sign-in address came back.");
  return data.url;
}
