import { handler } from "@/lib/auth-server";
import { withClientIp } from "@/lib/client-ip";
import { resultParamOf, ZOOM_PAGE, type ZoomApp, zoomAppCookie } from "@/lib/zoom-link";

/**
 * Settings' Connect Zoom buttons. Better Auth starts linking the member's Zoom through the
 * app they picked (their own, or the whole account), and the answer carries a cookie
 * naming that app for the return route. Better Auth refuses when nobody is signed in, and
 * that refusal is passed on as it is.
 */
export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as { wholeAccount?: unknown } | null;
  const app: ZoomApp = body?.wholeAccount === true ? "zoom-account" : "zoom";
  const param = resultParamOf(app);
  const headers = new Headers(request.headers);
  headers.delete("content-length");
  headers.set("content-type", "application/json");
  const link = new Request(new URL("/api/auth/link-social", request.url), {
    method: "POST",
    headers,
    body: JSON.stringify({
      provider: app,
      callbackURL: `${ZOOM_PAGE}?${param}=linked`,
      errorCallbackURL: `${ZOOM_PAGE}?${param}=refused`,
      disableRedirect: true,
    }),
  });
  const answer = await handler.POST(withClientIp(link));
  if (!answer.ok) return answer;
  const response = new Response(answer.body, { status: answer.status, headers: answer.headers });
  const secure = new URL(request.url).protocol === "https:";
  response.headers.append("set-cookie", zoomAppCookie(app, secure));
  return response;
}
