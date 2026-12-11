import { type ActionCtx, httpAction } from "../../_generated/server";

/** How a sign-in that came back without a code ended. */
export function failedHow(url: URL): "cancelled" | "refused" {
  return url.searchParams.get("error") === "access_denied" ? "cancelled" : "refused";
}

/**
 * The address a provider sends people back to after they sign in. With a code and the
 * state the sign-in started with, `finish` completes it and says where to go next;
 * otherwise the person goes back to `backTo`, told whether they cancelled.
 */
export function signInReturn(
  finish: (ctx: ActionCtx, code: string, state: string, url: URL) => Promise<string>,
  backTo: (failed: "cancelled" | "refused", url: URL) => string,
) {
  return httpAction(async (ctx, request) => {
    const url = new URL(request.url);
    const code = url.searchParams.get("code");
    const state = url.searchParams.get("state");
    const location =
      code && state ? await finish(ctx, code, state, url) : backTo(failedHow(url), url);
    return new Response(null, { status: 302, headers: { location } });
  });
}
