import { RequestContext } from "@mastra/core/request-context";
import { getFunctionName } from "convex/server";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { TURN_USER_KEY } from "../../src/mastra/lib/turn-user";
import { type DashClient, useDashClientForTests } from "../../src/mastra/takewon/convex";
import { forgetSessions, rememberSession } from "../../src/mastra/takewon/session-store";
import { teamsThreadOf } from "../../src/mastra/takewon/teams";
import {
  forgetThreadRuns,
  THREAD_KEY,
  threadRunSection,
} from "../../src/mastra/takewon/thread-run";

/**
 * A reply in a chat thread under one of the dashboard's posts: the agent is told which
 * run the post is about, so "this run" means that one.
 */
const USER = "channel:teams:thread";
const THREAD = "19:abc@thread.tacv2;messageid=1765000000000";
let asked: { name: string; args: unknown }[] = [];
let answer: unknown = null;

const client = {
  query: async (ref: never, args: unknown) => {
    asked.push({ name: getFunctionName(ref), args });
    return answer;
  },
};

const contextWith = (values: Record<string, unknown>) => {
  const context = new RequestContext();
  for (const [key, value] of Object.entries(values)) context.set(key, value);
  return context;
};

beforeEach(() => {
  asked = [];
  answer = null;
  forgetThreadRuns();
  useDashClientForTests(() => client as unknown as DashClient);
  rememberSession(USER, { convexToken: "t", organizationId: "team_1", automationId: null });
});
afterEach(() => {
  useDashClientForTests();
  forgetSessions();
});

describe("which run a Teams thread is about", () => {
  it("reads the thread from a reply in a channel thread, and nothing from a chat", () => {
    expect(teamsThreadOf({ conversation: { id: THREAD } })).toEqual({
      app: "teams",
      thread: THREAD,
    });
    expect(teamsThreadOf({ conversation: { id: "a:personal" } })).toBeNull();
    expect(teamsThreadOf(undefined)).toBeNull();
  });

  it("tells the agent the run and to check it, asking the dashboard as the person", async () => {
    answer = {
      runId: "run_2",
      automationId: "auto_1",
      automation: "Approval test",
      status: "done",
      said: "Approval test finished",
    };
    const text = await threadRunSection({
      requestContext: contextWith({
        [TURN_USER_KEY]: USER,
        [THREAD_KEY]: { app: "teams", thread: THREAD },
      }),
      now: new Date(),
    });
    expect(text).toContain('under takewon\'s post "Approval test finished"');
    expect(text).toContain("run run_2, now done");
    expect(text).toContain("call check_run with that runId");
    expect(asked).toEqual([
      { name: "review/chatAlerts:threadRun", args: { app: "teams", thread: THREAD } },
    ]);
  });

  it("says nothing outside a thread, or when the thread is not under a run's post", async () => {
    expect(
      await threadRunSection({
        requestContext: contextWith({ [TURN_USER_KEY]: USER }),
        now: new Date(),
      }),
    ).toBeUndefined();
    answer = null;
    expect(
      await threadRunSection({
        requestContext: contextWith({
          [TURN_USER_KEY]: USER,
          [THREAD_KEY]: { app: "teams", thread: THREAD },
        }),
        now: new Date(),
      }),
    ).toBeUndefined();
  });
});
