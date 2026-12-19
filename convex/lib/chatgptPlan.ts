// Signing in with ChatGPT so a self-hosted copy's agent runs on the person's ChatGPT plan
// (OpenAI's "ChatGPT plan usage" for apps people run themselves:
// https://developers.openai.com/siwc/quickstart). The pure parts live here:
// the sign-in address, reading back the address OpenAI sends the person to, checking the
// ID token, and which models the plan offers. convex/integrations/chatgptPlan.ts does the calls.

/** What OpenAI calls the app on its consent screen. */
export const APP_NAME = "takewon";

/** The client id an app signs in with the first time; OpenAI then issues its own. */
export const FIRST_CLIENT_ID = "dynamic_agent_client";

/**
 * OpenAI sends the person back only to an address on 127.0.0.1. Nothing listens there on
 * a server copy: the browser shows that the page can't be reached, and the person copies
 * the address from the address bar into Settings. Not 1455, which the Codex CLI listens on
 * while it signs in, so a Codex sign-in running at the same time can't catch ours.
 */
export const REDIRECT_URI = "http://127.0.0.1:1477/auth/callback";

/** What the plan lets an app do: plan inference needs chatgpt.tokens.use.direct. */
export const SCOPE =
  "openid profile email offline_access resource.invoke chatgpt.tokens.use.direct";
export const NEEDED_SCOPE = "chatgpt.tokens.use.direct";

/** Where the sign-in, token and revoke calls go. CHATGPT_AUTH_URL points tests at a stand-in. */
export function authBase(): string {
  return (process.env.CHATGPT_AUTH_URL ?? "https://auth.openai.com").replace(/\/+$/, "");
}

/** The API plan requests go to, and the resource the tokens are for. */
export function apiBase(): string {
  return (process.env.CHATGPT_API_URL ?? "https://api.openai.com/v1").replace(/\/+$/, "");
}

/** The issuer OpenAI's ID tokens carry. */
export const ISSUER = "https://auth.openai.com";

/** How long a sign-in started in Settings may take before it has to be started again. */
export const SIGN_IN_MINUTES = 15;

/** Where people see and limit what apps use of their plan. */
export const MANAGE_USAGE_URL = "https://chatgpt.com/settings/usage";

export function base64Url(bytes: Uint8Array): string {
  let text = "";
  for (const byte of bytes) text += String.fromCharCode(byte);
  return btoa(text).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function randomToken(bytes = 32): string {
  return base64Url(crypto.getRandomValues(new Uint8Array(bytes)));
}

/** The PKCE challenge for a verifier: base64url SHA-256, no padding. */
export async function challengeFor(verifier: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  return base64Url(new Uint8Array(digest));
}

/** A host id for one team's copy: opaque, never anything that names a person. */
export function newHostId(): string {
  return `urn:uuid:${crypto.randomUUID()}`;
}

/** The address Settings opens to start signing in. */
export function authorizeUrl(options: {
  clientId: string | null;
  hostId: string;
  state: string;
  nonce: string;
  challenge: string;
  loginHint?: string;
}): string {
  const url = new URL(`${authBase()}/api/accounts/authorize`);
  const first = !options.clientId;
  url.searchParams.set("client_id", options.clientId ?? FIRST_CLIENT_ID);
  // Only on the first sign-in: OpenAI names the app it registers from it.
  if (first) url.searchParams.set("agent_name_hint", APP_NAME);
  url.searchParams.set("ext_agent_host_id", options.hostId);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("redirect_uri", REDIRECT_URI);
  url.searchParams.set("scope", SCOPE);
  url.searchParams.set("resource", apiBase());
  url.searchParams.set("state", options.state);
  url.searchParams.set("nonce", options.nonce);
  url.searchParams.set("code_challenge", options.challenge);
  url.searchParams.set("code_challenge_method", "S256");
  if (!first && options.loginHint) url.searchParams.set("login_hint", options.loginHint);
  return url.toString();
}

export type Callback =
  | { kind: "code"; code: string; state: string; clientId: string | null }
  | { kind: "refused"; message: string }
  | { kind: "not-it" };

/**
 * Reads the address the person pasted: the one OpenAI sent their browser to after signing
 * in. It carries the code, the state Settings started with, and on a first sign-in the
 * client id OpenAI issued.
 */
export function readCallback(pasted: string): Callback {
  let url: URL;
  try {
    url = new URL(pasted.trim());
  } catch {
    return { kind: "not-it" };
  }
  const expected = new URL(REDIRECT_URI);
  if (url.origin !== expected.origin || url.pathname !== expected.pathname) {
    return { kind: "not-it" };
  }
  const error = url.searchParams.get("error");
  if (error) {
    return {
      kind: "refused",
      message:
        error === "access_denied"
          ? "The sign-in was cancelled on ChatGPT. Start again when you're ready."
          : "ChatGPT did not finish the sign-in. Start again.",
    };
  }
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  if (!code || !state) return { kind: "not-it" };
  const clientId = url.searchParams.get("client_id");
  return { kind: "code", code, state, clientId: clientId || null };
}

function decodePart(part: string): Record<string, unknown> | null {
  try {
    const padded = part.replace(/-/g, "+").replace(/_/g, "/");
    const text = atob(padded + "=".repeat((4 - (padded.length % 4)) % 4));
    const bytes = Uint8Array.from(text, (char) => char.charCodeAt(0));
    const value = JSON.parse(new TextDecoder().decode(bytes));
    return value && typeof value === "object" ? (value as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/**
 * Checks the ID token from the token call and returns who signed in. It came straight from
 * OpenAI's token endpoint over TLS, which OpenID Connect accepts in place of checking its
 * signature (Core 1.0, 3.1.3.7); the issuer, audience, expiry and nonce are still checked.
 */
export function readIdToken(
  idToken: string,
  expected: { clientId: string; nonce: string; now?: number },
): { email: string | null; subject: string } | null {
  const claims = decodePart(idToken.split(".")[1] ?? "");
  if (!claims) return null;
  const now = Math.floor((expected.now ?? Date.now()) / 1000);
  const audience = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  if (typeof claims.iss !== "string" || claims.iss.replace(/\/+$/, "") !== ISSUER) return null;
  if (!audience.includes(expected.clientId)) return null;
  if (typeof claims.exp !== "number" || claims.exp < now - 60) return null;
  if (claims.nonce !== expected.nonce) return null;
  if (typeof claims.sub !== "string" || !claims.sub) return null;
  return { email: typeof claims.email === "string" ? claims.email : null, subject: claims.sub };
}

/** Whether the granted scopes let the app use the plan. */
export function grantsPlan(scope: unknown): boolean {
  return typeof scope === "string" && scope.split(/\s+/).includes(NEEDED_SCOPE);
}

export type PlanModel = { slug: string; name: string };

/** The models the plan offers, from /v1/models: only those marked to be listed. */
export function planModels(body: unknown): PlanModel[] {
  const data = (body as { data?: unknown })?.data;
  if (!Array.isArray(data)) return [];
  const seen = new Set<string>();
  const models: PlanModel[] = [];
  for (const entry of data) {
    const model = entry as {
      slug?: unknown;
      id?: unknown;
      display_name?: unknown;
      visibility?: unknown;
    };
    if (model.visibility !== undefined && model.visibility !== "list") continue;
    const slug = typeof model.slug === "string" ? model.slug : model.id;
    if (typeof slug !== "string" || !/^[\w.:-]{1,80}$/.test(slug) || seen.has(slug)) continue;
    seen.add(slug);
    const name =
      typeof model.display_name === "string" && model.display_name ? model.display_name : slug;
    models.push({ slug, name: name.slice(0, 80) });
  }
  return models.slice(0, 40);
}

/** The id a team's model setting uses for a model on its ChatGPT plan. */
export const PLAN_PREFIX = "chatgpt/";
export const planModelId = (slug: string) => `${PLAN_PREFIX}${slug}`;
