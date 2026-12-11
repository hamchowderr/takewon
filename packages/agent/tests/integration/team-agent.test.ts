import type { AgentController } from "@mastra/core/agent-controller";
import { Mastra } from "@mastra/core/mastra";
import { RequestContext } from "@mastra/core/request-context";
import { InMemoryStore } from "@mastra/core/storage";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { standInDashboard } from "../../evals/stand-in-dashboard";
import { turnContextSections } from "../../src/mastra/lib/turn-context";
import { TURN_USER_KEY } from "../../src/mastra/lib/turn-user";
import { useDashClientForTests } from "../../src/mastra/takewon/convex";
import { forgetSessions, rememberSession } from "../../src/mastra/takewon/session-store";
import { forgetTeamBriefs, teamSection } from "../../src/mastra/takewon/team-brief";

/**
 * A team's own agent (Settings → Agent → Instructions And Skills), through the real
 * AgentController on the stand-in model (AIMock): what the team published reaches the
 * turn. Its instructions are in what the model is sent, its skill is listed beside
 * Takewon's own, and loading the skill hands the model the team's own know-how.
 */

const USER = "u-team-agent";
const PROMPT = "Team agent test: write hooks for my latest clip.";
const RULES = "Clips no longer than 45 seconds.";
const SKILL_STEPS = "Write three hooks under eight words each. Start with a question.";

const dashboard = standInDashboard();
let controller: AgentController;
let mastra: Mastra;

/** Capture every request body sent to the model provider (AIMock's /v1/messages). */
function captureProviderRequests() {
  const sent: string[] = [];
  const realFetch = globalThis.fetch;
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (url.includes("/v1/messages") && typeof init?.body === "string") sent.push(init.body);
    return realFetch(input, init);
  });
  return sent;
}

beforeAll(async () => {
  useDashClientForTests(() => dashboard.client);
  // As the server does at boot (src/mastra/index.ts): every turn carries the team's settings.
  if (!turnContextSections.includes(teamSection)) turnContextSections.push(teamSection);
  const { chatAgent } = await import("../../src/mastra/agents/chat");
  const ac = await import("../../src/mastra/lib/agent-controller");
  controller = ac.createChatAgentController({ storage: new InMemoryStore(), resourceId: USER });
  mastra = new Mastra({
    agents: { chat: chatAgent },
    agentControllers: { chat: controller },
    storage: new InMemoryStore(),
  });
  await controller.init();
}, 60_000);

afterAll(async () => {
  await controller?.destroy();
  await mastra?.shutdown();
  useDashClientForTests();
  forgetSessions();
  forgetTeamBriefs();
  turnContextSections.splice(turnContextSections.indexOf(teamSection), 1);
});

beforeEach(() => {
  forgetTeamBriefs();
  rememberSession(USER, { convexToken: "a-token", organizationId: "team_1", automationId: null });
});

async function turn(prompt: string) {
  const sent = captureProviderRequests();
  const session = await controller.createSession({ resourceId: USER });
  await session.thread.create();
  const requestContext = new RequestContext();
  requestContext.set(TURN_USER_KEY, USER);
  await session.sendMessage({ content: prompt, requestContext }).catch(() => {});
  const start = Date.now();
  while (session.run.isRunning()) {
    if (Date.now() - start > 20_000) throw new Error("timed out");
    await new Promise((r) => setTimeout(r, 25));
  }
  vi.restoreAllMocks();
  return sent.filter((body) => body.includes(prompt));
}

describe("a team's own agent reaches the turn", () => {
  it("sends the published instructions, lists the skill and loads it", async () => {
    dashboard.setBrief({
      model: null,
      text: `The team's own instructions for you.\n${RULES}`,
      skills: [
        {
          name: "hook-ideas",
          description: "Use when someone asks for hooks for a clip.",
          instructions: SKILL_STEPS,
        },
      ],
    });
    const sent = await turn(PROMPT);
    expect(sent.length).toBeGreaterThanOrEqual(2);
    const [first, second] = sent;
    expect(first).toContain(RULES);
    expect(first).toContain("hook-ideas");
    expect(first).toContain("Use when someone asks for hooks for a clip.");
    // Until it is loaded, a skill costs only its name and description.
    expect(first).not.toContain(SKILL_STEPS);
    // The hop after the skill call carries the team's own steps back to the model.
    expect(second).toContain(SKILL_STEPS);
  });

  it("sends neither when the team has published nothing", async () => {
    dashboard.setBrief(null);
    const [first] = await turn(PROMPT);
    expect(first).toBeDefined();
    expect(first).not.toContain(RULES);
    expect(first).not.toContain("hook-ideas");
  });
});
