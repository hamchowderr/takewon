import { createOpenAI } from "@ai-sdk/openai";
import type { RequestContext } from "@mastra/core/request-context";
import { env } from "../../lib/env";
import { TURN_USER_KEY } from "../lib/turn-user";
import { convexSiteUrl, dashboardSecret, signForDashboard } from "./dashboard-site";
import { sessionOf } from "./session-store";

/**
 * Turns on a team's ChatGPT plan: on a self-hosted copy, an owner can sign in with ChatGPT
 * in Settings → Agent (convex/chatgptPlan.ts) and pick one of the plan's models. Such a
 * model is named `chatgpt/<model>` and runs through OpenAI's Responses API with an access
 * token the dashboard hands over (/agent/chatgpt-plan), which it refreshes itself. The
 * dashboard never hands one over on the hosted edition.
 *
 * OpenAI's plan usage takes fewer request fields than its API does
 * (the "Preview limitations" page of https://developers.openai.com/siwc/quickstart), so
 * `planFetch` takes those out of each request on its way.
 */

export const PLAN_PREFIX = "chatgpt/";

export function isPlanModel(modelId: string | undefined): modelId is `chatgpt/${string}` {
  return !!modelId && /^chatgpt\/[\w.:-]{1,80}$/.test(modelId);
}

/** Where people see and limit what apps use of their plan. */
export const MANAGE_USAGE_URL = "https://chatgpt.com/settings/usage";

const FRESH_MS = 60_000;
const kept = new Map<string, { at: number; token: string | null }>();

type Read = (organizationId: string) => Promise<string | null | undefined>;

/** The team's access token from the dashboard: null when it has none, undefined when unknown. */
const readFromDashboard: Read = async (organizationId) => {
  const site = convexSiteUrl();
  const secret = dashboardSecret();
  if (!site || !secret) return undefined;
  try {
    const response = await fetch(`${site}/agent/chatgpt-plan`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${await signForDashboard(secret)}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ organizationId }),
      // A refresh with OpenAI may happen on the way.
      signal: AbortSignal.timeout(30_000),
    });
    if (response.status === 404) return null;
    if (!response.ok) return undefined;
    const body = (await response.json()) as { accessToken?: unknown };
    return typeof body.accessToken === "string" && body.accessToken ? body.accessToken : null;
  } catch {
    return undefined;
  }
};

let read: Read = readFromDashboard;

/** For tests: answer for the dashboard. Pass nothing to undo. */
export function usePlanTokensForTests(stand?: Read): void {
  read = stand ?? readFromDashboard;
  kept.clear();
}

/** The access token to the team's ChatGPT plan, or null when it has no sign-in. */
export async function planToken(organizationId: string | undefined): Promise<string | null> {
  if (!organizationId) return null;
  const found = kept.get(organizationId);
  if (found && Date.now() - found.at < FRESH_MS) return found.token;
  const token = await read(organizationId);
  if (token === undefined) return found?.token ?? null;
  kept.set(organizationId, { at: Date.now(), token });
  return token;
}

/** The plan token of the team the turn's person is working in. */
export async function planTokenForTurn(
  requestContext: Pick<RequestContext, "get"> | undefined,
): Promise<string | null> {
  const userId = requestContext?.get(TURN_USER_KEY);
  const session = sessionOf(typeof userId === "string" ? userId : undefined);
  return await planToken(session?.organizationId ?? undefined);
}

/** Request fields plan usage refuses (OpenAI's preview limitations). */
const NOT_TAKEN = [
  "background",
  "conversation",
  "max_output_tokens",
  "max_tool_calls",
  "metadata",
  "moderation",
  "multi_agent",
  "prompt",
  "prompt_cache_retention",
  "prompt_cache_key",
  "safety_identifier",
  "temperature",
  "top_logprobs",
  "top_p",
  "truncation",
  "user",
  "previous_response_id",
] as const;

/** Tools plan usage doesn't run: OpenAI's own hosted tools. Ours are function tools. */
const HOSTED_TOOLS = new Set([
  "image_generation",
  "file_search",
  "code_interpreter",
  "computer_use_preview",
  "computer_use",
  "mcp",
  "tool_search",
]);

/** A Responses API request body as plan usage takes it. */
export function forPlan(body: Record<string, unknown>): Record<string, unknown> {
  const next: Record<string, unknown> = { ...body, store: false, stream: true };
  for (const field of NOT_TAKEN) delete next[field];
  // Instructions go in as developer messages, not system ones.
  if (Array.isArray(next.input)) {
    next.input = next.input.map((item) =>
      item && typeof item === "object" && (item as { role?: unknown }).role === "system"
        ? { ...(item as object), role: "developer" }
        : item,
    );
  }
  if (Array.isArray(next.tools)) {
    next.tools = next.tools.filter(
      (tool) => !HOSTED_TOOLS.has(String((tool as { type?: unknown })?.type ?? "")),
    );
    if ((next.tools as unknown[]).length === 0) {
      delete next.tools;
      delete next.tool_choice;
    }
  }
  return next;
}

/** What the person is told when the plan turns a request down, by OpenAI's error code. */
export function planProblem(code: string | undefined, status: number): string {
  switch (code) {
    case "subscription_sharing_usage_limit_exceeded":
      return `Your ChatGPT plan's usage limit is reached. See ${MANAGE_USAGE_URL} to check or change it, or pick another model in Settings → Agent.`;
    case "subscription_sharing_user_not_eligible":
      return "This ChatGPT plan can't be used in other apps. Go, Plus, Pro and Business plans can. Pick another model in Settings → Agent.";
    case "subscription_sharing_invalid_user":
      return "The ChatGPT sign-in has ended. Sign in with ChatGPT again in Settings → Agent.";
    case "subscription_sharing_usage_unavailable":
    case "subscription_sharing_user_unavailable":
      return "ChatGPT plan usage is not available right now. Try again in a moment.";
    default:
      if (status === 401) {
        return "The ChatGPT sign-in was not accepted. Sign in with ChatGPT again in Settings → Agent.";
      }
      if (status === 429) {
        return `Your ChatGPT plan's usage limit is reached. See ${MANAGE_USAGE_URL}.`;
      }
      return "ChatGPT turned the request down. Try again, or pick another model in Settings → Agent.";
  }
}

/**
 * The fetch the plan model uses: request bodies made fit for plan usage, and refusals
 * rewritten so the person reads what happened and what to do.
 */
export function planFetch(inner: typeof fetch = fetch): typeof fetch {
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    let next = init;
    if (init?.body && typeof init.body === "string") {
      try {
        const body = JSON.parse(init.body) as Record<string, unknown>;
        next = { ...init, body: JSON.stringify(forPlan(body)) };
      } catch {
        // Not JSON: sent as it is.
      }
    }
    const response = await inner(input, next);
    if (response.ok) return response;
    const text = await response.text();
    let code: string | undefined;
    try {
      const parsed = JSON.parse(text) as { error?: { code?: unknown }; detail?: unknown };
      code = typeof parsed.error?.code === "string" ? parsed.error.code : undefined;
    } catch {
      // Not JSON.
    }
    return new Response(
      JSON.stringify({
        error: {
          message: planProblem(code, response.status),
          type: "chatgpt_plan",
          code: code ?? null,
        },
      }),
      { status: response.status, headers: { "content-type": "application/json" } },
    );
  }) as typeof fetch;
}

/** The model for `chatgpt/<model>` on the team's plan token. */
export function planModel(modelId: `chatgpt/${string}`, token: string) {
  const provider = createOpenAI({
    apiKey: token,
    baseURL: env.CHATGPT_API_URL,
    name: "chatgpt",
    fetch: planFetch(),
  });
  return provider.responses(modelId.slice(PLAN_PREFIX.length));
}
