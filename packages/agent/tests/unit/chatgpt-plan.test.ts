import { describe, expect, it } from "vitest";
import { MODEL_ALLOWLIST } from "../../src/mastra/lib/model-allowlist";
import {
  forPlan,
  isPlanModel,
  planFetch,
  planProblem,
  planToken,
  usePlanTokensForTests,
} from "../../src/mastra/takewon/chatgpt-plan";

/** The parts of a turn on a team's ChatGPT plan that need no model (takewon/chatgpt-plan.ts). */

describe("ChatGPT plan models", () => {
  it("are named chatgpt/<model> and allowed as model picks", () => {
    expect(isPlanModel("chatgpt/gpt-6.2-sol")).toBe(true);
    expect(isPlanModel("chatgpt/")).toBe(false);
    expect(isPlanModel("chatgpt/../../x")).toBe(false);
    expect(isPlanModel("openai/gpt-4.1-mini")).toBe(false);
    expect(MODEL_ALLOWLIST.has("chatgpt/gpt-6.2-sol")).toBe(true);
    expect(MODEL_ALLOWLIST.has("anthropic/claude-sonnet-5-5")).toBe(true);
    expect(MODEL_ALLOWLIST.has("openai/gpt-9")).toBe(false);
  });

  it("cut a request down to what plan usage takes", () => {
    expect(
      forPlan({
        model: "gpt-6.2-sol",
        temperature: 1,
        top_p: 0.9,
        max_output_tokens: 100,
        metadata: { a: 1 },
        previous_response_id: "resp_1",
        store: true,
        input: [
          { role: "system", content: "Be brief." },
          { role: "user", content: [{ type: "input_text", text: "Hi" }] },
        ],
        tools: [{ type: "function", name: "listFiles" }, { type: "image_generation" }],
      }),
    ).toEqual({
      model: "gpt-6.2-sol",
      store: false,
      stream: true,
      input: [
        { role: "developer", content: "Be brief." },
        { role: "user", content: [{ type: "input_text", text: "Hi" }] },
      ],
      tools: [{ type: "function", name: "listFiles" }],
    });
    expect(forPlan({ model: "m", tools: [{ type: "file_search" }], tool_choice: "auto" })).toEqual({
      model: "m",
      store: false,
      stream: true,
    });
  });

  it("say what to do when the plan turns a request down", async () => {
    expect(planProblem("subscription_sharing_usage_limit_exceeded", 429)).toMatch(
      /usage limit is reached.*chatgpt\.com\/settings\/usage/,
    );
    expect(planProblem(undefined, 401)).toMatch(/Sign in with ChatGPT again/);

    const refuse = planFetch(async () =>
      Response.json(
        { error: { code: "subscription_sharing_usage_limit_exceeded", message: "x" } },
        { status: 429 },
      ),
    );
    const answer = await refuse("https://api.test/v1/responses", {
      method: "POST",
      body: JSON.stringify({ model: "m", temperature: 1 }),
    });
    expect(answer.status).toBe(429);
    expect(((await answer.json()) as { error: { message: string } }).error.message).toMatch(
      /usage limit is reached/,
    );

    let sentBody = "";
    const pass = planFetch(async (_input, init) => {
      sentBody = String(init?.body);
      return new Response("ok");
    });
    await pass("https://api.test/v1/responses", {
      method: "POST",
      body: JSON.stringify({ model: "m", temperature: 1 }),
    });
    expect(JSON.parse(sentBody)).toEqual({ model: "m", store: false, stream: true });
  });

  it("read the plan token once a minute, and none for a team without a sign-in", async () => {
    const asked: string[] = [];
    usePlanTokensForTests(async (team) => {
      asked.push(team);
      return team === "team_1" ? "token-1" : null;
    });
    expect(await planToken("team_1")).toBe("token-1");
    expect(await planToken("team_1")).toBe("token-1");
    expect(await planToken("team_2")).toBeNull();
    expect(await planToken(undefined)).toBeNull();
    expect(asked).toEqual(["team_1", "team_2"]);
    usePlanTokensForTests();
  });
});
