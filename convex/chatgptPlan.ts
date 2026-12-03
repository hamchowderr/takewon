import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc } from "./_generated/dataModel";
import {
  action,
  internalAction,
  internalMutation,
  internalQuery,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import { MANAGER_ROLES, requireMember } from "./lib/authz";
import {
  apiBase,
  authBase,
  authorizeUrl,
  challengeFor,
  grantsPlan,
  newHostId,
  PLAN_PREFIX,
  type PlanModel,
  planModels,
  randomToken,
  readCallback,
  readIdToken,
  REDIRECT_URI,
  SIGN_IN_MINUTES,
} from "./lib/chatgptPlan";
import { decryptSecret, encryptSecret } from "./lib/crypto";
import { getEdition } from "./lib/edition";
import { DEFAULT_PARALLEL_JOBS } from "./lib/queue";

/**
 * Signing in with ChatGPT, so the agent runs on the team's ChatGPT plan instead of an API
 * key: OpenAI's "ChatGPT plan usage" for apps people run themselves
 * (https://developers.openai.com/siwc/quickstart).
 *
 * Self-hosted copies only. On the hosted edition every function here refuses, the agent
 * server is never handed a token, and Settings does not show it: the hosted app does not
 * offer plan usage at all.
 *
 * The sign-in: Settings asks `start` for OpenAI's sign-in address and opens it. OpenAI
 * sends the person back to an address on 127.0.0.1, which nothing answers on a server
 * copy, so the person copies that address from the browser and pastes it into Settings;
 * `finish` reads the code from it and trades it for tokens with the PKCE verifier kept
 * here. Only the agent server gets an access token back (http.ts /agent/chatgpt-plan),
 * refreshed here when it is about to run out.
 */

const HOSTED_REFUSAL = "Signing in with ChatGPT is only for self-hosted copies of takewon.";

function refuseOnHosted() {
  if (getEdition() === "hosted") {
    throw new ConvexError({ code: "forbidden", message: HOSTED_REFUSAL });
  }
}

type Tokens = { accessToken: string; refreshToken: string; idToken: string | null };

async function settingsOf(ctx: QueryCtx | MutationCtx, organizationId: string) {
  return await ctx.db
    .query("teamSettings")
    .withIndex("by_organization", (q) => q.eq("organizationId", organizationId))
    .first();
}

/** What the sign-in needs to know about the team: its host id and any client id it has. */
export const prepare = internalMutation({
  args: { organizationId: v.string() },
  handler: async (
    ctx,
    { organizationId },
  ): Promise<{ userId: string; hostId: string; clientId: string | null; email?: string }> => {
    const { userId } = await requireMember(ctx, organizationId, MANAGER_ROLES);
    const settings = await settingsOf(ctx, organizationId);
    let client = settings?.chatgptClient;
    if (!client) {
      client = { hostId: newHostId() };
      if (settings) await ctx.db.patch(settings._id, { chatgptClient: client });
      else {
        await ctx.db.insert("teamSettings", {
          organizationId,
          maxParallelJobs: DEFAULT_PARALLEL_JOBS,
          chatgptClient: client,
        });
      }
    }
    return {
      userId,
      hostId: client.hostId,
      clientId: client.clientId ?? null,
      email: client.email,
    };
  },
});

export const saveAttempt = internalMutation({
  args: {
    organizationId: v.string(),
    state: v.string(),
    nonce: v.string(),
    verifierCipher: v.string(),
    hostId: v.string(),
    clientId: v.union(v.string(), v.null()),
    startedBy: v.string(),
  },
  handler: async (ctx, attempt) => {
    // One sign-in at a time per team: starting again replaces the one before.
    for (const old of await ctx.db
      .query("chatgptSignIns")
      .withIndex("by_organization", (q) => q.eq("organizationId", attempt.organizationId))
      .collect()) {
      await ctx.db.delete(old._id);
    }
    await ctx.db.insert("chatgptSignIns", {
      ...attempt,
      expiresAt: Date.now() + SIGN_IN_MINUTES * 60_000,
    });
  },
});

/** Takes the sign-in a pasted address belongs to, once: a code works only one time. */
export const takeAttempt = internalMutation({
  args: { organizationId: v.string(), state: v.string() },
  handler: async (ctx, { organizationId, state }): Promise<Doc<"chatgptSignIns"> | null> => {
    await requireMember(ctx, organizationId, MANAGER_ROLES);
    const attempt = await ctx.db
      .query("chatgptSignIns")
      .withIndex("by_state", (q) => q.eq("state", state))
      .first();
    if (!attempt || attempt.organizationId !== organizationId) return null;
    await ctx.db.delete(attempt._id);
    return attempt.expiresAt < Date.now() ? null : attempt;
  },
});

export const save = internalMutation({
  args: {
    organizationId: v.string(),
    cipher: v.string(),
    clientId: v.string(),
    hostId: v.string(),
    email: v.union(v.string(), v.null()),
    models: v.array(v.object({ slug: v.string(), name: v.string() })),
    expiresAt: v.number(),
    setBy: v.string(),
  },
  handler: async (ctx, { organizationId, ...plan }) => {
    const chatgptPlan = { ...plan, setAt: Date.now() };
    const chatgptClient = {
      hostId: plan.hostId,
      clientId: plan.clientId,
      ...(plan.email ? { email: plan.email } : {}),
    };
    const settings = await settingsOf(ctx, organizationId);
    if (settings) await ctx.db.patch(settings._id, { chatgptPlan, chatgptClient });
    else {
      await ctx.db.insert("teamSettings", {
        organizationId,
        maxParallelJobs: DEFAULT_PARALLEL_JOBS,
        chatgptPlan,
        chatgptClient,
      });
    }
  },
});

/** Fresh tokens after a refresh, and the models the plan offers now. */
export const saveRefreshed = internalMutation({
  args: {
    organizationId: v.string(),
    cipher: v.string(),
    expiresAt: v.number(),
    models: v.optional(v.array(v.object({ slug: v.string(), name: v.string() }))),
  },
  handler: async (ctx, { organizationId, cipher, expiresAt, models }) => {
    const settings = await settingsOf(ctx, organizationId);
    if (!settings?.chatgptPlan) return;
    await ctx.db.patch(settings._id, {
      chatgptPlan: {
        ...settings.chatgptPlan,
        cipher,
        expiresAt,
        ...(models && models.length > 0 ? { models } : {}),
        refreshingUntil: undefined,
      },
    });
  },
});

/** Removes the team's sign-in, and a plan model the team had picked, which can't run now. */
export const forget = internalMutation({
  args: { organizationId: v.string() },
  handler: async (ctx, { organizationId }) => {
    const settings = await settingsOf(ctx, organizationId);
    if (!settings?.chatgptPlan) return;
    const agent = settings.agent?.model?.startsWith(PLAN_PREFIX)
      ? { ...settings.agent, model: null }
      : undefined;
    await ctx.db.patch(settings._id, { chatgptPlan: undefined, ...(agent ? { agent } : {}) });
  },
});

/** For signing out: the caller must manage the team. Returns the stored tokens. */
export const forSignOut = internalQuery({
  args: { organizationId: v.string() },
  handler: async (ctx, { organizationId }) => {
    await requireMember(ctx, organizationId, MANAGER_ROLES);
    const plan = (await settingsOf(ctx, organizationId))?.chatgptPlan;
    return plan ? { cipher: plan.cipher, clientId: plan.clientId } : null;
  },
});

export const planOf = internalQuery({
  args: { organizationId: v.string() },
  handler: async (ctx, { organizationId }) =>
    (await settingsOf(ctx, organizationId))?.chatgptPlan ?? null,
});

/**
 * Lets one call refresh the tokens. "go": this call refreshes; "wait": another is at it;
 * "none": the team has no sign-in any more.
 */
export const beginRefresh = internalMutation({
  args: { organizationId: v.string() },
  handler: async (ctx, { organizationId }): Promise<"go" | "wait" | "none"> => {
    const settings = await settingsOf(ctx, organizationId);
    const plan = settings?.chatgptPlan;
    if (!settings || !plan) return "none";
    const now = Date.now();
    if (plan.refreshingUntil && plan.refreshingUntil > now) return "wait";
    await ctx.db.patch(settings._id, { chatgptPlan: { ...plan, refreshingUntil: now + 30_000 } });
    return "go";
  },
});

export const endRefresh = internalMutation({
  args: { organizationId: v.string() },
  handler: async (ctx, { organizationId }) => {
    const settings = await settingsOf(ctx, organizationId);
    if (settings?.chatgptPlan) {
      await ctx.db.patch(settings._id, {
        chatgptPlan: { ...settings.chatgptPlan, refreshingUntil: undefined },
      });
    }
  },
});

async function postForm(path: string, fields: Record<string, string>) {
  return await fetch(`${authBase()}${path}`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
    body: new URLSearchParams(fields).toString(),
    signal: AbortSignal.timeout(20_000),
  });
}

/** The models the plan offers, or null when OpenAI couldn't be asked. */
async function fetchModels(accessToken: string): Promise<PlanModel[] | null> {
  try {
    const response = await fetch(`${apiBase()}/models`, {
      headers: { authorization: `Bearer ${accessToken}` },
      signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) return null;
    return planModels(await response.json());
  } catch {
    return null;
  }
}

function unreachable(): never {
  throw new ConvexError({
    code: "unavailable",
    message: "ChatGPT could not be reached. Try again in a moment.",
  });
}

/** Starts signing in: the address of OpenAI's sign-in page. Owners and admins. */
export const start = action({
  args: { organizationId: v.string() },
  returns: v.object({ url: v.string(), redirectUri: v.string() }),
  handler: async (ctx, { organizationId }): Promise<{ url: string; redirectUri: string }> => {
    refuseOnHosted();
    const team = await ctx.runMutation(internal.chatgptPlan.prepare, { organizationId });
    const verifier = randomToken(48);
    const state = randomToken();
    const nonce = randomToken();
    await ctx.runMutation(internal.chatgptPlan.saveAttempt, {
      organizationId,
      state,
      nonce,
      verifierCipher: await encryptSecret(verifier),
      hostId: team.hostId,
      clientId: team.clientId,
      startedBy: team.userId,
    });
    const url = authorizeUrl({
      clientId: team.clientId,
      hostId: team.hostId,
      state,
      nonce,
      challenge: await challengeFor(verifier),
      ...(team.email ? { loginHint: team.email } : {}),
    });
    return { url, redirectUri: REDIRECT_URI };
  },
});

/** Finishes signing in from the address the person pasted. Owners and admins. */
export const finish = action({
  args: { organizationId: v.string(), address: v.string() },
  returns: v.object({ email: v.union(v.string(), v.null()), models: v.number() }),
  handler: async (
    ctx,
    { organizationId, address },
  ): Promise<{ email: string | null; models: number }> => {
    refuseOnHosted();
    const callback = readCallback(address);
    if (callback.kind === "refused") {
      throw new ConvexError({ code: "invalid_input", message: callback.message });
    }
    if (callback.kind === "not-it") {
      throw new ConvexError({
        code: "invalid_input",
        message:
          "That isn't the address ChatGPT sent you to. Copy the whole address that starts with http://127.0.0.1 from your browser.",
      });
    }
    const attempt = await ctx.runMutation(internal.chatgptPlan.takeAttempt, {
      organizationId,
      state: callback.state,
    });
    if (!attempt) {
      throw new ConvexError({
        code: "invalid_input",
        message:
          "That sign-in has run out or was already used. Start again with Continue with ChatGPT.",
      });
    }
    // A first sign-in comes back with the client id OpenAI issued; a later one keeps the
    // id the team already has, and one that names another is refused.
    if (attempt.clientId && callback.clientId && callback.clientId !== attempt.clientId) {
      throw new ConvexError({
        code: "invalid_input",
        message: "ChatGPT answered for a different app. Start again with Continue with ChatGPT.",
      });
    }
    const clientId = attempt.clientId ?? callback.clientId;
    if (!clientId || clientId === "dynamic_agent_client") {
      throw new ConvexError({
        code: "invalid_input",
        message:
          "ChatGPT didn't finish setting up takewon. Start again with Continue with ChatGPT.",
      });
    }

    let response: Response;
    try {
      response = await postForm("/api/accounts/oauth/token", {
        grant_type: "authorization_code",
        client_id: clientId,
        code: callback.code,
        code_verifier: await decryptSecret(attempt.verifierCipher),
        redirect_uri: REDIRECT_URI,
        resource: apiBase(),
      });
    } catch {
      unreachable();
    }
    if (response.status >= 500) unreachable();
    const body = (await response.json().catch(() => ({}))) as Record<string, unknown>;
    if (!response.ok || typeof body.access_token !== "string") {
      throw new ConvexError({
        code: "invalid_input",
        message: "ChatGPT didn't accept that sign-in. Start again with Continue with ChatGPT.",
      });
    }
    if (!grantsPlan(body.scope)) {
      throw new ConvexError({
        code: "invalid_input",
        message:
          "ChatGPT signed you in but didn't allow takewon to use your plan. Start again and allow it.",
      });
    }
    const who =
      typeof body.id_token === "string"
        ? readIdToken(body.id_token, { clientId, nonce: attempt.nonce })
        : null;
    if (!who) {
      throw new ConvexError({
        code: "invalid_input",
        message: "ChatGPT's answer could not be checked. Start again with Continue with ChatGPT.",
      });
    }
    if (typeof body.refresh_token !== "string") {
      throw new ConvexError({
        code: "invalid_input",
        message: "ChatGPT didn't let takewon stay signed in. Start again and allow it.",
      });
    }
    const tokens: Tokens = {
      accessToken: body.access_token,
      refreshToken: body.refresh_token,
      idToken: body.id_token as string,
    };
    const models = (await fetchModels(tokens.accessToken)) ?? [];
    const lifetime = typeof body.expires_in === "number" ? body.expires_in : 3600;
    await ctx.runMutation(internal.chatgptPlan.save, {
      organizationId,
      cipher: await encryptSecret(JSON.stringify(tokens)),
      clientId,
      hostId: attempt.hostId,
      email: who.email,
      models,
      expiresAt: Date.now() + lifetime * 1000,
      setBy: attempt.startedBy,
    });
    return { email: who.email, models: models.length };
  },
});

/** Signs the team out of ChatGPT: the refresh token is revoked with OpenAI. Owners and admins. */
export const signOut = action({
  args: { organizationId: v.string() },
  handler: async (ctx, { organizationId }): Promise<void> => {
    const stored = await ctx.runQuery(internal.chatgptPlan.forSignOut, { organizationId });
    if (!stored) return;
    try {
      const tokens = JSON.parse(await decryptSecret(stored.cipher)) as Tokens;
      const config = await fetch(`${authBase()}/.well-known/openid-configuration`, {
        signal: AbortSignal.timeout(10_000),
      }).then((r) => (r.ok ? (r.json() as Promise<{ revocation_endpoint?: unknown }>) : {}));
      const endpoint =
        typeof (config as { revocation_endpoint?: unknown }).revocation_endpoint === "string"
          ? (config as { revocation_endpoint: string }).revocation_endpoint
          : `${authBase()}/api/accounts/oauth/revoke`;
      await fetch(endpoint, {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          token: tokens.refreshToken,
          token_type_hint: "refresh_token",
          client_id: stored.clientId,
        }).toString(),
        signal: AbortSignal.timeout(10_000),
      });
    } catch {
      // Signing out here still works when OpenAI can't be reached; the person can also
      // disconnect Takewon in their ChatGPT settings.
    }
    await ctx.runMutation(internal.chatgptPlan.forget, { organizationId });
  },
});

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

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * An access token for the team's plan, for the agent server: the stored one while it has
 * more than two minutes left, otherwise a refreshed one. Null on the hosted edition, when
 * the team never signed in, or when its sign-in has ended.
 */
export const tokenFor = internalAction({
  args: { organizationId: v.string() },
  handler: async (
    ctx,
    { organizationId },
  ): Promise<{ accessToken: string; models: PlanModel[] } | null> => {
    if (getEdition() === "hosted") return null;
    for (let tries = 0; tries < 20; tries++) {
      const plan = await ctx.runQuery(internal.chatgptPlan.planOf, { organizationId });
      if (!plan) return null;
      const tokens = JSON.parse(await decryptSecret(plan.cipher)) as Tokens;
      if (plan.expiresAt - Date.now() > 120_000) {
        return { accessToken: tokens.accessToken, models: plan.models };
      }
      const turn = await ctx.runMutation(internal.chatgptPlan.beginRefresh, { organizationId });
      if (turn === "none") return null;
      if (turn === "wait") {
        await sleep(1000);
        continue;
      }
      let response: Response;
      try {
        response = await postForm("/api/accounts/oauth/token", {
          grant_type: "refresh_token",
          client_id: plan.clientId,
          refresh_token: tokens.refreshToken,
          resource: apiBase(),
        });
      } catch {
        await ctx.runMutation(internal.chatgptPlan.endRefresh, { organizationId });
        // The old token may still have a little time on it.
        return plan.expiresAt > Date.now()
          ? { accessToken: tokens.accessToken, models: plan.models }
          : null;
      }
      const body = (await response.json().catch(() => ({}))) as Record<string, unknown>;
      if (!response.ok || typeof body.access_token !== "string") {
        const code = typeof body.error === "string" ? body.error : "";
        if (SIGNED_OUT_ERRORS.has(code) || response.status === 401) {
          await ctx.runMutation(internal.chatgptPlan.forget, { organizationId });
          return null;
        }
        await ctx.runMutation(internal.chatgptPlan.endRefresh, { organizationId });
        return plan.expiresAt > Date.now()
          ? { accessToken: tokens.accessToken, models: plan.models }
          : null;
      }
      const next: Tokens = {
        accessToken: body.access_token,
        refreshToken:
          typeof body.refresh_token === "string" ? body.refresh_token : tokens.refreshToken,
        idToken: typeof body.id_token === "string" ? body.id_token : tokens.idToken,
      };
      const models = await fetchModels(next.accessToken);
      const lifetime = typeof body.expires_in === "number" ? body.expires_in : 3600;
      await ctx.runMutation(internal.chatgptPlan.saveRefreshed, {
        organizationId,
        cipher: await encryptSecret(JSON.stringify(next)),
        expiresAt: Date.now() + lifetime * 1000,
        ...(models ? { models } : {}),
      });
      return { accessToken: next.accessToken, models: models ?? plan.models };
    }
    return null;
  },
});
