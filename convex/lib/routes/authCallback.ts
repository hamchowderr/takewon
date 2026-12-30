import { httpAction } from "../../_generated/server";

/**
 * A connected service's registered callback address (on CONVEX_SITE_URL), passed on to
 * Better Auth's own callback on the dashboard, with the code and state as they came. The
 * browser follows it with its cookies for the dashboard, which carry the sign-in's state
 * (lib/connectionProviders.ts). The service's address stays as it is registered, so no
 * service console changes.
 */
export function toAuthCallback(providerId: string) {
  return httpAction(async (_ctx, request) => authCallbackFor(providerId, request));
}

/** The redirect `toAuthCallback` answers with, for a route that shares its address. */
export function authCallbackFor(providerId: string, request: Request): Response {
  const site = (process.env.SITE_URL ?? "").replace(/\/+$/, "");
  const { search } = new URL(request.url);
  return new Response(null, {
    status: 302,
    headers: { location: `${site}/api/auth/callback/${providerId}${search}` },
  });
}
