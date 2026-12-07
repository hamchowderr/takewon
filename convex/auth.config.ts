import { getAuthConfigProvider } from "@convex-dev/better-auth/auth-config";
import type { AuthConfig } from "convex/server";

// With JWKS set, Convex checks sign-in tokens against these keys instead of fetching
// /api/auth/convex/jwks from itself after every new token. Unset, it fetches as before.
// Set it with: npx convex run auth:getLatestJwks | npx convex env set JWKS
// https://labs.convex.dev/better-auth/experimental (Static JWKS)
export default {
  providers: [getAuthConfigProvider({ jwks: process.env.JWKS })],
} satisfies AuthConfig;
