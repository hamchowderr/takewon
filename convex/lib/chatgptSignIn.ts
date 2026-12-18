import { ConvexError } from "convex/values";
import { type Callback, FIRST_CLIENT_ID, grantsPlan, readIdToken } from "./chatgptPlan";

// Reading what ChatGPT answers when a team signs in with its plan, and when the sign-in
// is refreshed. Each check that fails tells the person what to do next.

export type Tokens = { accessToken: string; refreshToken: string; idToken: string | null };

/** Stops the sign-in with a message for the person. */
function refuse(message: string): never {
  throw new ConvexError({ code: "invalid_input", message });
}

/** The code and state in the address the person pasted, or why it can't be used. */
export function codeOf(callback: Callback) {
  if (callback.kind === "refused") refuse(callback.message);
  if (callback.kind === "not-it") {
    refuse(
      "That isn't the address ChatGPT sent you to. Copy the whole address that starts with http://127.0.0.1 from your browser.",
    );
  }
  return callback;
}

/**
 * The client id to trade the code with. A first sign-in comes back with the client id
 * OpenAI issued; a later one keeps the id the team already has, and one that names
 * another is refused.
 */
export function clientIdFor(kept: string | null | undefined, answered: string | null): string {
  if (kept && answered && answered !== kept) {
    refuse("ChatGPT answered for a different app. Start again with Continue with ChatGPT.");
  }
  const clientId = kept ?? answered;
  if (!clientId || clientId === FIRST_CLIENT_ID) {
    refuse("ChatGPT didn't finish setting up takewon. Start again with Continue with ChatGPT.");
  }
  return clientId;
}

/**
 * What a sign-in gave: its tokens, who signed in and for how many seconds. Refused when
 * ChatGPT did not accept it, did not allow the plan, or left out the identity or the
 * refresh token.
 */
export function signInFrom(
  ok: boolean,
  body: Record<string, unknown>,
  expected: { clientId: string; nonce: string },
): { tokens: Tokens; email: string | null; lifetime: number } {
  if (!ok || typeof body.access_token !== "string") {
    refuse("ChatGPT didn't accept that sign-in. Start again with Continue with ChatGPT.");
  }
  if (!grantsPlan(body.scope)) {
    refuse(
      "ChatGPT signed you in but didn't allow takewon to use your plan. Start again and allow it.",
    );
  }
  const who = typeof body.id_token === "string" ? readIdToken(body.id_token, expected) : null;
  if (!who) {
    refuse("ChatGPT's answer could not be checked. Start again with Continue with ChatGPT.");
  }
  if (typeof body.refresh_token !== "string") {
    refuse("ChatGPT didn't let takewon stay signed in. Start again and allow it.");
  }
  return {
    tokens: {
      accessToken: body.access_token,
      refreshToken: body.refresh_token,
      idToken: body.id_token as string,
    },
    email: who.email,
    lifetime: lifetimeOf(body),
  };
}

/** How many seconds a token lasts: as ChatGPT says, or an hour. */
export function lifetimeOf(body: Record<string, unknown>): number {
  return typeof body.expires_in === "number" ? body.expires_in : 3600;
}

/** Refresh failures that mean the sign-in is over and the person has to sign in again. */
const SIGNED_OUT_ERRORS = new Set([
  "invalid_grant",
  "invalid_refresh_token",
  "token_expired",
  "refresh_token_expired",
  "refresh_token_invalidated",
  "refresh_token_reused",
  "invalid_client",
]);

/**
 * What a refresh answer means: new tokens, the sign-in is over ("signed_out"), or a
 * failure worth trying again later ("failed"). Tokens ChatGPT leaves out are kept.
 */
export function refreshedFrom(
  status: number,
  body: Record<string, unknown>,
  old: Tokens,
): Tokens | "signed_out" | "failed" {
  if (status < 200 || status >= 300 || typeof body.access_token !== "string") {
    const code = typeof body.error === "string" ? body.error : "";
    return SIGNED_OUT_ERRORS.has(code) || status === 401 ? "signed_out" : "failed";
  }
  return {
    accessToken: body.access_token,
    refreshToken: typeof body.refresh_token === "string" ? body.refresh_token : old.refreshToken,
    idToken: typeof body.id_token === "string" ? body.id_token : old.idToken,
  };
}
