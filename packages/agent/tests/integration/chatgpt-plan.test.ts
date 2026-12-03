import { InMemoryStore } from "@mastra/core/storage";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createChatAgentController } from "../../src/mastra/lib/agent-controller";
import { MODEL_ALLOWLIST } from "../../src/mastra/lib/model-allowlist";
import { usePlanTokensForTests } from "../../src/mastra/takewon/chatgpt-plan";
import { forgetSessions, rememberSession } from "../../src/mastra/takewon/session-store";
import { createControllerRoutes } from "../../src/mastra/routes/controller";
import type { ChatServerDeps } from "../../src/mastra/routes/types";
import { ctx, deps, find } from "../helpers/route-harness";

/**
 * A turn on a team's ChatGPT plan (takewon/chatgpt-plan.ts): the request goes to OpenAI's
 * Responses API (here AIMock) on the plan's token, cut down to what plan usage takes.
 */

type Sent = { url: string; auth: string | null; body: Record<string, unknown> };

function captureRequests() {
  const sent: Sent[] = [];
  const realFetch = globalThis.fetch;
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (/\/v1\/(responses|messages)$/.test(url) && typeof init?.body === "string") {
      const headers = new Headers(init.headers);
      sent.push({
        url,
        auth: headers.get("authorization") ?? headers.get("x-api-key"),
        body: JSON.parse(init.body) as Record<string, unknown>,
      });
    }
    return realFetch(input, init);
  });
  return sent;
}

async function postStream(resourceId: string, text: string, model: string) {
  const controller = createChatAgentController({
    storage: new InMemoryStore(),
    resourceId,
    browser: null,
  });
  await controller.init();
  const session = await controller.createSession({ resourceId });
  try {
    const route = find(
      createControllerRoutes(
        deps({
          modelAllowlist: MODEL_ALLOWLIST,
          getSession: () => Promise.resolve(session),
          getAgentController: () =>
            Promise.resolve(
              controller as unknown as Awaited<ReturnType<ChatServerDeps["getAgentController"]>>,
            ),
        }),
      ),
      "/agent-controller/stream",
      "POST",
    );
    const { c } = ctx({ resourceId, body: { text, timeZone: "UTC", model } });
    const res = await route.handler(c);
    if (res instanceof Response) await res.text();
  } finally {
    await controller.destroy();
  }
}

const signedIn = (user: string, team: string) =>
  rememberSession(user, { convexToken: "token", organizationId: team, automationId: null });

afterEach(() => {
  vi.restoreAllMocks();
  usePlanTokensForTests();
  forgetSessions();
});

describe("a team's ChatGPT plan (AIMock)", () => {
  it("runs the turn on the plan token, with only the fields plan usage takes", async () => {
    usePlanTokensForTests(async (team) => (team === "team_plan" ? "plan-access-token" : null));
    signedIn("u-plan", "team_plan");
    const sent = captureRequests();
    await postStream(
      "u-plan",
      "Make me an automation that clips every upload for TikTok.",
      "chatgpt/gpt-6.2-sol",
    );

    const request = sent.find(
      (r) => r.url.endsWith("/v1/responses") && r.body.model === "gpt-6.2-sol",
    );
    expect(request).toBeDefined();
    expect(request?.auth).toBe("Bearer plan-access-token");
    expect(request?.body.store).toBe(false);
    expect(request?.body.stream).toBe(true);
    for (const field of ["temperature", "top_p", "max_output_tokens", "metadata", "user"]) {
      expect(request?.body).not.toHaveProperty(field);
    }
    const input = (request?.body.input ?? []) as { role?: string }[];
    expect(input.some((item) => item.role === "system")).toBe(false);
    expect(input.some((item) => item.role === "developer")).toBe(true);
    // Nothing went to Anthropic for the turn.
    expect(
      sent.some((r) => r.url.endsWith("/v1/messages") && JSON.stringify(r.body).includes("TikTok")),
    ).toBe(false);
  });

  it("runs on the server's own model when the team has no ChatGPT sign-in", async () => {
    usePlanTokensForTests(async () => null);
    signedIn("u-plan-none", "team_no_plan");
    const sent = captureRequests();
    await postStream(
      "u-plan-none",
      "Make me an automation that clips every upload for TikTok.",
      "chatgpt/gpt-6.2-sol",
    );
    expect(sent.some((r) => r.url.endsWith("/v1/responses"))).toBe(false);
    expect(
      sent.some((r) => r.url.endsWith("/v1/messages") && r.body.model === "claude-sonnet-4-6"),
    ).toBe(true);
  });
});
