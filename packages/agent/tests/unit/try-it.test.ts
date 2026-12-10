import type { RequestContext } from "@mastra/core/request-context";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  TRY_MODE_TOOLS,
  AUTO_ALLOWED_TOOLS,
  PLAN_MODE_TOOLS,
} from "../../src/mastra/lib/tool-categories";
import {
  parseTry,
  realResourceOf,
  TRY_KEY,
  tryingOf,
  tryResourceOf,
} from "../../src/mastra/lib/try-it";
import { turnRequestContextSchema } from "../../src/mastra/lib/turn-keys";
import { TURN_USER_KEY } from "../../src/mastra/lib/turn-user";
import { createControllerRoutes } from "../../src/mastra/routes/controller";
import type { ChatServerDeps } from "../../src/mastra/routes/types";
import { type DashClient, useDashClientForTests } from "../../src/mastra/takewon/convex";
import {
  forgetSessions,
  personOf,
  rememberSession,
  sessionOf,
} from "../../src/mastra/takewon/session-store";
import { teamAgentTools } from "../../src/mastra/takewon/team-agent-tools";
import { forgetTeamBriefs, teamBriefFor } from "../../src/mastra/takewon/team-brief";
import { ctx, deps, find } from "../helpers/route-harness";

/**
 * The Agent page's Try It panel: a person chats with the team's draft (or an earlier
 * version) on a Session of its own, in a mode that makes nothing, and the turn reads the
 * version being tried.
 */

afterEach(() => {
  useDashClientForTests();
  forgetSessions();
  forgetTeamBriefs();
});

describe("try chats", () => {
  it("run under their own resource id, as the person", () => {
    expect(tryResourceOf("u1~team")).toBe("u1~team#try");
    expect(tryResourceOf("u1~team#try")).toBe("u1~team#try");
    expect(realResourceOf("u1~team#try")).toBe("u1~team");
    expect(realResourceOf("u1~team")).toBe("u1~team");
    expect(personOf("u1~team#try")).toBe("u1");
    rememberSession("u1~team", { convexToken: "t", organizationId: "team", automationId: null });
    expect(sessionOf("u1~team#try")?.organizationId).toBe("team");
  });

  it("take only the draft or a whole version number", () => {
    expect(parseTry("draft")).toBe("draft");
    expect(parseTry(3)).toBe(3);
    for (const odd of [0, -1, 1.5, "3", "published", null, undefined, {}]) {
      expect(parseTry(odd)).toBeUndefined();
    }
    expect(turnRequestContextSchema.safeParse({ [TRY_KEY]: "draft" }).success).toBe(true);
    expect(turnRequestContextSchema.safeParse({ [TRY_KEY]: "live" }).success).toBe(false);
  });

  it("offer only tools that look, the skill tools and the draft tools", () => {
    for (const name of ["dash_overview", "skill", "skill_read", "knowledge_search"]) {
      expect(TRY_MODE_TOOLS).toContain(name);
    }
    for (const name of ["save_team_skill", "remove_team_skill", "team_agent_draft", "would_do"]) {
      expect(TRY_MODE_TOOLS).toContain(name);
    }
    for (const name of [
      "create_automation",
      "change_automation",
      "switch_automation",
      "set_up_workflow",
      "try_automation",
      "make_folder",
      "move_files",
      "start_schedule",
      "subagent",
      "generateImage",
      "mastra_workspace_write_file",
      "browser_goto",
    ]) {
      expect(TRY_MODE_TOOLS).not.toContain(name);
    }
    // The draft tools never ask: publishing on the Agent page is the gate.
    expect(AUTO_ALLOWED_TOOLS).toEqual(expect.arrayContaining(["save_team_skill", "would_do"]));
    expect(PLAN_MODE_TOOLS).not.toContain("save_team_skill");
  });
});

describe("the team brief a try turn reads", () => {
  it("is the version being tried, read again a few seconds later", async () => {
    const asked: Array<{ args: unknown }> = [];
    useDashClientForTests(
      () =>
        ({
          query: async (_fn: unknown, args: unknown) => {
            asked.push({ args });
            return { model: null, text: "Draft rules", skills: [] };
          },
          mutation: async () => null,
          action: async () => null,
        }) as unknown as DashClient,
    );
    rememberSession("u1~team", { convexToken: "t", organizationId: "team", automationId: null });
    const draft = await teamBriefFor("u1~team#try", "draft");
    expect(draft?.text).toBe("Draft rules");
    expect(asked[0]?.args).toEqual({ organizationId: "team", version: "draft" });
    await teamBriefFor("u1~team", 2);
    expect(asked[1]?.args).toEqual({ organizationId: "team", version: 2 });
    await teamBriefFor("u1~team");
    expect(asked[2]?.args).toEqual({ organizationId: "team" });
  });
});

describe("would_do", () => {
  const run = (requestContext: Map<string, unknown>) =>
    // biome-ignore lint/suspicious/noExplicitAny: the tool's execute context is loose here
    (teamAgentTools.would_do.execute as any)(
      { kind: "automation", summary: "Captions on every upload" },
      { requestContext },
    );

  it("says what it would make while trying, and refuses outside a try chat", async () => {
    expect(await run(new Map([[TRY_KEY, "draft"]]))).toEqual({
      kind: "automation",
      summary: "Captions on every upload",
      made: false,
    });
    expect(await run(new Map())).toMatchObject({
      error: expect.stringContaining("not a try chat"),
    });
    expect(tryingOf(new Map([[TRY_KEY, 4]]))).toBe(4);
  });
});

describe("save_team_skill", () => {
  it("saves the whole skill to the draft of the team the person has open", async () => {
    const calls: unknown[] = [];
    useDashClientForTests(
      () =>
        ({
          query: async () => null,
          mutation: async (_fn: unknown, args: unknown) => {
            calls.push(args);
            return { name: "hook-ideas", made: true, level: "passed", findings: [] };
          },
          action: async () => null,
        }) as unknown as DashClient,
    );
    rememberSession("u1~team", { convexToken: "t", organizationId: "team", automationId: null });
    const skill = { name: "hook-ideas", description: "For hooks.", instructions: "Write three." };
    // biome-ignore lint/suspicious/noExplicitAny: the tool's execute context is loose here
    const out = await (teamAgentTools.save_team_skill.execute as any)(skill, {
      agent: { resourceId: "u1~team#try" },
    });
    expect(out).toMatchObject({ made: true, level: "passed" });
    expect(calls).toEqual([{ organizationId: "team", skill }]);
  });
});

// biome-ignore lint/suspicious/noExplicitAny: fake Session events are loose by design
type AnyEvent = any;

function fakeSession(id: string) {
  return {
    id,
    thread: {
      create: vi.fn(async () => {}),
      switch: vi.fn(async () => {}),
      list: vi.fn(async () => [{ id: `${id}-thread` }]),
      requireId: () => `${id}-thread`,
    },
    model: { switch: vi.fn(async () => {}), get: () => "m", getDefault: () => "m" },
    mode: { get: vi.fn(() => "chat"), switch: vi.fn(async () => {}) },
    subscribe: vi.fn((_fn: (e: AnyEvent) => void) => () => {}),
    sendMessage: vi.fn(async (_message: unknown) => {}),
    respondToToolApproval: vi.fn(() => ({ accepted: true })),
    abort: vi.fn(),
    displayState: { get: () => ({ isRunning: false }) },
  };
}

function routes(own: ReturnType<typeof fakeSession>, trying: ReturnType<typeof fakeSession>) {
  const controller = {
    getToolCategory: () => null,
    listModes: () => [{ id: "chat" }, { id: "plan" }, { id: "try" }],
  };
  return createControllerRoutes(
    deps({
      getSession: async () => own as unknown as Awaited<ReturnType<ChatServerDeps["getSession"]>>,
      getTrySession: async () =>
        trying as unknown as Awaited<ReturnType<ChatServerDeps["getSession"]>>,
      getAgentController: async () =>
        controller as unknown as Awaited<ReturnType<ChatServerDeps["getAgentController"]>>,
    }),
  );
}

describe("the chat routes with a try field", () => {
  it("stream on the try Session, in the try mode, with the version on the request context", async () => {
    const own = fakeSession("own");
    const trying = fakeSession("try");
    const route = find(routes(own, trying), "/agent-controller/stream", "POST");
    const { c } = ctx({ body: { text: "hooks please", try: "draft" }, resourceId: "u1~team" });
    await ((await route.handler(c)) as Response).text();
    expect(own.sendMessage).not.toHaveBeenCalled();
    expect(trying.mode.switch).toHaveBeenCalledWith({ modeId: "try" });
    const sent = trying.sendMessage.mock.calls[0]?.[0] as { requestContext: RequestContext };
    expect(sent.requestContext.get(TRY_KEY)).toBe("draft");
    expect(sent.requestContext.get(TURN_USER_KEY)).toBe("u1~team");
  });

  it("never let a real chat switch into the try mode", async () => {
    const own = fakeSession("own");
    const route = find(routes(own, fakeSession("try")), "/agent-controller/stream", "POST");
    const { c } = ctx({ body: { text: "hi", mode: "try" }, resourceId: "u1~team" });
    await ((await route.handler(c)) as Response).text();
    expect(own.mode.switch).not.toHaveBeenCalled();
    const sent = own.sendMessage.mock.calls[0]?.[0] as { requestContext: RequestContext };
    expect(sent.requestContext.get(TRY_KEY)).toBeUndefined();
  });

  it("refuse a thread that is not the try Session's own", async () => {
    const route = find(
      routes(fakeSession("own"), fakeSession("try")),
      "/agent-controller/stream",
      "POST",
    );
    const { c, captured } = ctx({
      body: { text: "hi", try: "draft", threadId: "own-thread" },
      resourceId: "u1~team",
    });
    await route.handler(c);
    expect(captured.status).toBe(404);
  });

  it("answer approvals and stops on the try Session", async () => {
    const own = fakeSession("own");
    const trying = fakeSession("try");
    const all = routes(own, trying);
    const approve = find(all, "/agent-controller/approve", "POST");
    await approve.handler(
      ctx({ body: { decision: "approve", toolCallId: "call-1", try: 3 }, resourceId: "u1" }).c,
    );
    expect(trying.respondToToolApproval).toHaveBeenCalled();
    expect(own.respondToToolApproval).not.toHaveBeenCalled();
    const abort = find(all, "/agent-controller/abort", "POST");
    await abort.handler(ctx({ body: { try: "draft" }, resourceId: "u1" }).c);
    expect(trying.abort).toHaveBeenCalled();
    expect(own.abort).not.toHaveBeenCalled();
  });
});
