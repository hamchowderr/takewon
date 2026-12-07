import { ConvexError } from "convex/values";

/**
 * Whether a Convex call failed for a sign-in reason. The server helpers in auth-server.ts
 * use it with the cached sign-in token: on any other failure they fetch a fresh token and
 * try once more. This is the helper from the @convex-dev/better-auth Next.js example.
 */
export function isAuthError(error: unknown): boolean {
  const message =
    (error instanceof ConvexError && typeof error.data === "string" && error.data) ||
    (error instanceof Error && error.message) ||
    "";
  return /auth/i.test(message);
}
