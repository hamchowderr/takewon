import {
  clearZoomAppCookie,
  cookieValue,
  ZOOM_APP_COOKIE,
  ZOOM_PAGE,
  zoomAppOf,
} from "@/lib/zoom-link";

/**
 * Zoom's answer, passed on from its registered address on the Convex site
 * (convex/lib/routes/connections.ts). The cookie the Connect button set names the app the
 * member started with, so the code and state go to that Better Auth provider, which checks
 * them. Without the cookie (it lasts ten minutes) the sign-in cannot finish, and Settings
 * says so.
 */
export function GET(request: Request) {
  const url = new URL(request.url);
  const app = zoomAppOf(cookieValue(request.headers.get("cookie"), ZOOM_APP_COOKIE));
  const location = app ? `/api/auth/callback/${app}${url.search}` : `${ZOOM_PAGE}?zoom=refused`;
  const headers = new Headers({ location });
  headers.append("set-cookie", clearZoomAppCookie(url.protocol === "https:"));
  return new Response(null, { status: 302, headers });
}
