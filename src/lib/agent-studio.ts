import { signServerToken } from "@/lib/mastra-proxy";

/** How long a Studio sign-in lasts. Studio keeps the token until its tab is reloaded. */
export const STUDIO_TOKEN_SECONDS = 8 * 60 * 60;

export type StudioProblem = "not-allowed" | "no-address" | "no-secret";

/**
 * The address that opens Studio signed in, or why it cannot be opened. The token goes in
 * Studio's `auth_header` parameter, which it sends as the Authorization header on every
 * call and never stores.
 */
export async function studioLink({
  canOpen,
  address,
  secret,
  userId,
  now = Date.now(),
}: {
  canOpen: boolean;
  address: string | null;
  secret: string | undefined;
  userId: string;
  now?: number;
}): Promise<{ url: string } | { problem: StudioProblem }> {
  if (!canOpen) return { problem: "not-allowed" };
  if (!address) return { problem: "no-address" };
  if (!secret) return { problem: "no-secret" };
  const token = await signServerToken(secret, userId, now, STUDIO_TOKEN_SECONDS);
  const url = new URL(address.endsWith("/") ? address : `${address}/`);
  url.searchParams.set("auth_header", `Bearer ${token}`);
  return { url: url.toString() };
}
