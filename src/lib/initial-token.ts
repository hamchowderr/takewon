import { getSessionCookie } from "better-auth/cookies";
import { headers } from "next/headers";

import { getToken } from "@/lib/auth-server";

/**
 * The Convex sign-in token for this request, handed to the page so Convex can sign in
 * before the browser has fetched a session and token of its own (the @convex-dev/better-auth
 * Next.js example passes `getToken()` to the provider the same way).
 *
 * Without a Better Auth session cookie the visitor is signed out and nothing is fetched.
 * The cookie check only looks for the cookie; `getToken` checks the session. A failed fetch
 * only costs the head start: the browser then fetches its own token as before.
 */
export async function initialConvexToken(): Promise<string | null> {
  if (getSessionCookie(await headers()) === null) return null;
  return (await getToken().catch(() => undefined)) ?? null;
}
