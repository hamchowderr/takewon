import { convexBetterAuthNextJs } from "@convex-dev/better-auth/nextjs";

import { isAuthError } from "@/lib/auth-errors";

export const {
  handler,
  preloadAuthQuery,
  isAuthenticated,
  getToken,
  fetchAuthQuery,
  fetchAuthMutation,
  fetchAuthAction,
} = convexBetterAuthNextJs({
  convexUrl: process.env.NEXT_PUBLIC_CONVEX_URL!,
  convexSiteUrl: process.env.NEXT_PUBLIC_CONVEX_SITE_URL!,
  // Reuse the unexpired Convex token from the request's convex_jwt cookie instead of asking
  // the auth server for a new one on every page and API call.
  // https://labs.convex.dev/better-auth/experimental (JWT Caching)
  jwtCache: { enabled: true, isAuthError },
});
