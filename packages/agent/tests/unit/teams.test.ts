import { afterEach, describe, expect, it, vi } from "vitest";

const env = vi.hoisted(() => ({
  CONVEX_URL: undefined as string | undefined,
  CONVEX_SITE_URL: undefined as string | undefined,
  MASTRA_JWT_SECRET: undefined as string | undefined,
  SLACK_API_URL: undefined as string | undefined,
  DISCORD_BOT_TOKEN: undefined as string | undefined,
  DISCORD_APPLICATION_ID: undefined as string | undefined,
  DISCORD_PUBLIC_KEY: undefined as string | undefined,
  DISCORD_API_URL: undefined as string | undefined,
  TEAMS_APP_ID: undefined as string | undefined,
  TEAMS_APP_PASSWORD: undefined as string | undefined,
  TEAMS_APP_TENANT_ID: undefined as string | undefined,
  TEAMS_APP_NAME: undefined as string | undefined,
  PRODUCT_SITE_URL: undefined as string | undefined,
}));
vi.mock("../../src/lib/env", () => ({ env }));

import { TURN_USER_KEY } from "../../src/mastra/lib/turn-user";
import {
  byPlatform,
  chatChannels,
  actionByPlatform,
  onReviewMessage,
} from "../../src/mastra/takewon/channels";
import { forgetSessions, sessionOf } from "../../src/mastra/takewon/session-store";
import {
  asTheTeamsWriter,
  helpText,
  keepTyping,
  onTeamsAlertButton,
  quickReply,
  welcomeOnInstall,
  welcomeText,
  withStoreRules,
  questionFor,
  teamsRefusal,
  reviewQuestionFor,
  type TeamsPerson,
  teamsReady,
  teamsReviewRepliesOnly,
  useTeamsDashboardForTests,
  usePressDashboardForTests,
  useReviewDashboardForTests,
} from "../../src/mastra/takewon/teams";

// The agent in Microsoft Teams, on the dashboard's one bot: who wrote (their Microsoft
// account and organization), which Teams team it was in, and that the agent acts as them.

afterEach(() => {
  useTeamsDashboardForTests();
  usePressDashboardForTests();
  useReviewDashboardForTests();
  forgetSessions();
  for (const key of Object.keys(env) as (keyof typeof env)[]) env[key] = undefined;
});

const IN_A_CHANNEL = {
  serviceUrl: "https://smba.trafficmanager.net/amer/",
  from: { id: "29:abc", aadObjectId: "aad-ada" },
  conversation: { id: "19:edits@thread.tacv2", tenantId: "tenant-1" },
  channelData: {
    tenant: { id: "tenant-1" },
    team: { id: "19:team@thread.tacv2", name: "Video team" },
  },
};

function message(raw: object = IN_A_CHANNEL, isBot = false) {
  return { raw, author: { userId: "29:abc", isBot, isMe: false } } as never;
}
function thread(id = "teams:abc:def") {
  return { id, post: vi.fn(async () => undefined) };
}
function context() {
  const values = new Map<string, unknown>();
  return { requestContext: { set: (k: string, v: unknown) => values.set(k, v) }, values };
}
const ADA: TeamsPerson = {
  ok: true,
  userId: "u1",
  name: "Ada",
  organizationId: "team_1",
  convexToken: "jwt-ada",
};

describe("what the dashboard is asked about a Teams message", () => {
  it("names the Microsoft account, organization and the Teams team it was in", () => {
    expect(questionFor(IN_A_CHANNEL)).toEqual({
      tenantId: "tenant-1",
      aadObjectId: "aad-ada",
      teamId: "19:team@thread.tacv2",
      teamName: "Video team",
      serviceUrl: "https://smba.trafficmanager.net/amer/",
    });
  });

  it("leaves the team out of a direct message, and gives up without an account", () => {
    expect(
      questionFor({
        from: { aadObjectId: "aad-ada" },
        channelData: { tenant: { id: "tenant-1" } },
      }),
    ).toEqual({ tenantId: "tenant-1", aadObjectId: "aad-ada" });
    expect(questionFor({ from: {} })).toBeNull();
  });

  it("names the person's own chat with the bot, where their alerts then go", () => {
    expect(
      questionFor({
        serviceUrl: "https://smba.trafficmanager.net/amer/",
        from: { aadObjectId: "aad-ada" },
        conversation: { id: "a:1abc", conversationType: "personal", tenantId: "tenant-1" },
      }),
    ).toEqual({
      tenantId: "tenant-1",
      aadObjectId: "aad-ada",
      personalConversationId: "a:1abc",
      serviceUrl: "https://smba.trafficmanager.net/amer/",
    });
    // A group chat is not theirs alone.
    expect(
      questionFor({
        serviceUrl: "https://smba.trafficmanager.net/amer/",
        from: { aadObjectId: "aad-ada" },
        conversation: {
          id: "19:group@thread.v2",
          conversationType: "groupChat",
          tenantId: "tenant-1",
        },
      }),
    ).toEqual({ tenantId: "tenant-1", aadObjectId: "aad-ada" });
    expect(questionFor(undefined)).toBeNull();
  });
});

describe("who the agent works for in Teams", () => {
  it("acts as the linked teammate who wrote", async () => {
    const asked: Record<string, string>[] = [];
    useTeamsDashboardForTests(async (body) => {
      asked.push(body);
      return ADA;
    });
    const t = thread();
    const ctx = context();
    const next = vi.fn(async () => undefined);
    await asTheTeamsWriter(t as never, message(), next, ctx as never);
    expect(asked[0]).toMatchObject({ tenantId: "tenant-1", aadObjectId: "aad-ada" });
    expect(next).toHaveBeenCalledOnce();
    const resource = `channel:${t.id}`;
    expect(ctx.values.get(TURN_USER_KEY)).toBe(resource);
    expect(sessionOf(resource)).toMatchObject({ convexToken: "jwt-ada", organizationId: "team_1" });
  });

  it("tells someone who has not linked their Microsoft account how to, and does nothing else", async () => {
    useTeamsDashboardForTests(async () => ({ ok: false, reason: "not_linked" }));
    const t = thread();
    const next = vi.fn();
    await asTheTeamsWriter(t as never, message(), next, context() as never);
    expect(next).not.toHaveBeenCalled();
    expect(t.post).toHaveBeenCalledWith(expect.stringContaining("Link my Microsoft account"));
  });

  it("passes on the dashboard's own words when it says no", async () => {
    const said = "Your free trial has ended, so nothing new starts.";
    useTeamsDashboardForTests(async () => ({ ok: false, reason: "refused", message: said }));
    const t = thread();
    await asTheTeamsWriter(t as never, message(), vi.fn(), context() as never);
    expect(t.post).toHaveBeenCalledWith(said);
  });

  it("ignores bots, and says so plainly when it cannot tell who wrote", async () => {
    const asked = vi.fn(async () => ADA);
    useTeamsDashboardForTests(asked);
    const t = thread();
    await asTheTeamsWriter(t as never, message(IN_A_CHANNEL, true), vi.fn(), context() as never);
    expect(t.post).not.toHaveBeenCalled();
    await asTheTeamsWriter(t as never, message({}), vi.fn(), context() as never);
    expect(asked).not.toHaveBeenCalled();
    expect(t.post).toHaveBeenCalledWith(expect.stringContaining("can't reach the dashboard"));
  });

  it("every refusal is in plain words", () => {
    expect(teamsRefusal({ ok: false, reason: "not_connected" })).toMatch(/not linked to a team/);
    expect(teamsRefusal(ADA)).toBe("");
  });
});

describe("which chat app a message goes through", () => {
  it("sends a Teams thread to the Teams writer check", async () => {
    useTeamsDashboardForTests(async () => ({ ok: false, reason: "not_connected" }));
    const t = thread("teams:abc:def");
    await byPlatform(t as never, message(), vi.fn(), context() as never);
    expect(t.post).toHaveBeenCalledWith(expect.stringContaining("not linked to a team"));
  });

  it("reads untagged channel messages only for review threads", () => {
    env.TEAMS_APP_ID = "c4d4ec4e-0000-0000-0000-000000000001";
    env.TEAMS_APP_PASSWORD = "a-bot-password";
    env.MASTRA_JWT_SECRET = "the-agent-shared-secret-of-at-least-32-chars";
    env.CONVEX_SITE_URL = "https://site.test";
    expect(chatChannels()?.handlers?.onMessage).toBe(onReviewMessage);
  });

  it("is in Teams only with a bot, the shared secret and the dashboard address", () => {
    expect(teamsReady()).toBe(false);
    expect(chatChannels()).toBeUndefined();
    env.TEAMS_APP_ID = "c4d4ec4e-0000-0000-0000-000000000001";
    env.TEAMS_APP_PASSWORD = "a-bot-password";
    env.MASTRA_JWT_SECRET = "the-agent-shared-secret-of-at-least-32-chars";
    env.CONVEX_SITE_URL = "https://site.test";
    expect(teamsReady()).toBe(true);
    env.TEAMS_APP_TENANT_ID = "11111111-2222-3333-4444-555555555555";
    expect(Object.keys(chatChannels()?.adapters ?? {})).toContain("teams");
  });
});

describe("Approve and Send back pressed on a Teams alert card", () => {
  function pressed(actionId: string, threadId = "teams:abc:def", raw: object = IN_A_CHANNEL) {
    const post = vi.fn(async () => undefined);
    return {
      event: {
        actionId,
        value: "step-1",
        threadId,
        user: { userId: "29:abc", isBot: false },
        raw,
        thread: { post },
      } as never,
      post,
    };
  }

  it("hands the press to the dashboard with who pressed it, and says nothing when it worked", async () => {
    const asked: Record<string, unknown>[] = [];
    usePressDashboardForTests(async (body) => {
      asked.push(body);
      return { ok: true, message: "Approved." };
    });
    const { event, post } = pressed("takewon_alert_approve");
    const next = vi.fn(async () => undefined);
    await onTeamsAlertButton(event, next, {} as never);
    // A card with inputs (a tool the agent asks about) sends what the person left in them.
    const withInputs = pressed("takewon_alert_send_back").event as { values?: unknown };
    withInputs.values = { takewon_tool_reason: "The ending matters." };
    await onTeamsAlertButton(withInputs as never, next, {} as never);
    expect(asked).toEqual([
      {
        tenantId: "tenant-1",
        aadObjectId: "aad-ada",
        runStepId: "step-1",
        decision: "approve",
        inputs: {},
      },
      {
        tenantId: "tenant-1",
        aadObjectId: "aad-ada",
        runStepId: "step-1",
        decision: "send_back",
        inputs: { takewon_tool_reason: "The ending matters." },
      },
    ]);
    expect(next).not.toHaveBeenCalled();
    expect(post).not.toHaveBeenCalled();
  });

  it("tells the presser the dashboard's answer when it did not work", async () => {
    usePressDashboardForTests(async () => ({
      ok: false,
      message: "Someone has already decided this.",
    }));
    const { event, post } = pressed("takewon_alert_send_back");
    await onTeamsAlertButton(event, vi.fn(), {} as never);
    expect(post).toHaveBeenCalledWith("Someone has already decided this.");
  });

  it("leaves other buttons, and other apps' presses, to the default handler", async () => {
    const asked = vi.fn(async () => ({ ok: true, message: "" }));
    usePressDashboardForTests(asked);
    for (const [actionId, threadId] of [
      ["tool_approve", "teams:abc:def"],
      ["takewon_alert_approve", "discord:1:2"],
    ]) {
      const next = vi.fn(async () => undefined);
      await onTeamsAlertButton(pressed(actionId, threadId).event, next, {} as never);
      expect(next).toHaveBeenCalledOnce();
    }
    expect(asked).not.toHaveBeenCalled();
  });

  it("is wired in only when Teams is set up", () => {
    env.TEAMS_APP_ID = "c4d4ec4e-0000-0000-0000-000000000001";
    env.TEAMS_APP_PASSWORD = "a-bot-password";
    env.MASTRA_JWT_SECRET = "the-agent-shared-secret-of-at-least-32-chars";
    env.CONVEX_SITE_URL = "https://site.test";
    // Telegram presses are taken first; Teams and Discord ones go on to onChatAlertButton.
    expect(chatChannels()?.handlers?.onAction).toBe(actionByPlatform);
  });

  it("a Teams press goes through the shared button handler to the dashboard", async () => {
    const asked = vi.fn(async () => ({ ok: true, message: "Approved." }));
    usePressDashboardForTests(asked);
    const next = vi.fn(async () => undefined);
    await actionByPlatform(pressed("takewon_alert_approve").event, next, {} as never);
    expect(asked).toHaveBeenCalledOnce();
    expect(next).not.toHaveBeenCalled();
  });
});

const IN_A_THREAD = {
  ...IN_A_CHANNEL,
  id: "activity-7",
  text: "<at>takewon</at> looks good",
  conversation: { id: "19:edits@thread.tacv2;messageid=root-1", tenantId: "tenant-1" },
};

function said(raw: object, text: string, isBot = false) {
  return { raw, text, author: { userId: "29:abc", isBot, isMe: false } } as never;
}

describe("replies in a Teams review thread", () => {
  it("names the channel, the thread, the message and the words", () => {
    expect(reviewQuestionFor(IN_A_THREAD, "looks good")).toEqual({
      tenantId: "tenant-1",
      aadObjectId: "aad-ada",
      conversationId: "19:edits@thread.tacv2",
      rootActivityId: "root-1",
      activityId: "activity-7",
      text: "looks good",
      botName: "takewon",
    });
    // A message straight in the channel, not in a thread, is no reply.
    expect(reviewQuestionFor(IN_A_CHANNEL, "hi")).toBeNull();
  });

  it("goes into the review and the agent does not answer", async () => {
    const asked: Record<string, string>[] = [];
    useReviewDashboardForTests(async (body) => {
      asked.push(body);
      return { handled: true, added: true, message: null };
    });
    const person = vi.fn(async () => ADA);
    useTeamsDashboardForTests(person);
    const t = thread();
    const next = vi.fn();
    await asTheTeamsWriter(t as never, said(IN_A_THREAD, "looks good"), next, context() as never);
    expect(asked[0]).toMatchObject({ rootActivityId: "root-1", activityId: "activity-7" });
    expect(next).not.toHaveBeenCalled();
    expect(person).not.toHaveBeenCalled();
    expect(t.post).not.toHaveBeenCalled();
  });

  it("passes on what to tell someone whose reply stays in Teams", async () => {
    useReviewDashboardForTests(async () => ({
      handled: true,
      added: false,
      message: "Your reply stays in Teams: link your Microsoft account.",
    }));
    const t = thread();
    await teamsReviewRepliesOnly(t as never, said(IN_A_THREAD, "hi"), vi.fn(), context() as never);
    expect(t.post).toHaveBeenCalledWith(expect.stringContaining("stays in Teams"));
  });

  it("a thread that is not a review is left alone untagged, and answered when tagged", async () => {
    useReviewDashboardForTests(async () => ({ handled: false }));
    useTeamsDashboardForTests(async () => ADA);
    const t = thread();
    const next = vi.fn(async () => undefined);
    await teamsReviewRepliesOnly(
      t as never,
      said(IN_A_THREAD, "how did the last run go"),
      next,
      context() as never,
    );
    expect(next).not.toHaveBeenCalled();
    expect(t.post).not.toHaveBeenCalled();
    await asTheTeamsWriter(
      t as never,
      said(IN_A_THREAD, "how did the last run go"),
      next,
      context() as never,
    );
    expect(next).toHaveBeenCalledOnce();
  });

  it("untagged messages in other apps, and from bots, are never read", async () => {
    const asked = vi.fn(async () => ({ handled: true as const, added: true, message: null }));
    useReviewDashboardForTests(asked);
    await teamsReviewRepliesOnly(
      thread("slack:C1:1") as never,
      said(IN_A_THREAD, "hi"),
      vi.fn(),
      context() as never,
    );
    await teamsReviewRepliesOnly(
      thread() as never,
      said(IN_A_THREAD, "hi", true),
      vi.fn(),
      context() as never,
    );
    expect(asked).not.toHaveBeenCalled();
  });
});

describe("someone the agent does not know yet", () => {
  it("gets a link that connects their Microsoft account in one go, not a code", () => {
    const connectUrl = "https://app.example.test/link/teams?team=t1";
    const text = teamsRefusal({ ok: false, reason: "not_linked", connectUrl });
    expect(text).toContain(connectUrl);
    expect(text).not.toMatch(/Link my|code/);
  });
});

describe("what the Teams Store asks of the bot", () => {
  function said(text: string) {
    return { ...(message() as object), text } as never;
  }

  it("answers hi, hello and help at once, linked or not, without the agent", async () => {
    const asked = vi.fn(async () => ADA);
    useTeamsDashboardForTests(asked);
    for (const text of ["help", "Help!", "<at>takewon</at> help", "hi", "Hello", "@takewon hey"]) {
      const t = thread();
      const next = vi.fn();
      await asTheTeamsWriter(t as never, said(text), next, context() as never);
      expect(t.post).toHaveBeenCalledWith(expect.stringContaining("I build, test and run"));
      expect(next).not.toHaveBeenCalled();
    }
    expect(asked).not.toHaveBeenCalled();
    expect(quickReply("help me caption this upload")).toBeNull();
    expect(quickReply("")).toBeNull();
  });

  it("a bare mention, with nothing after it, gets the help", () => {
    expect(quickReply("<at>takewon</at>")).toBe(helpText());
    expect(quickReply("@takewon ")).toBe(helpText());
    expect(quickReply("<at>takewon</at> ?")).toBe(helpText());
    // A file sent with no words is not a mention: it goes on to the agent.
    expect(quickReply("")).toBeNull();
  });

  it("help says how to start, where to get access, and that answers are AI's", () => {
    env.PRODUCT_SITE_URL = "https://example.test/";
    const text = helpText();
    expect(text).toContain("[Ask for access](https://example.test)");
    expect(text).toContain("written by AI");
    expect(text).toContain("[Report a problem](https://example.test/support)");
    env.PRODUCT_SITE_URL = undefined;
    expect(helpText()).toContain("https://takewon.com/support");
  });

  it("someone from an organization not on takewon is shown a way in", () => {
    expect(teamsRefusal({ ok: false, reason: "not_connected" })).toContain(
      "[Ask for access](https://takewon.com)",
    );
  });

  it("welcomes a person in their own chat, and a team in the channel, naming who added it", () => {
    expect(welcomeText({ conversation: { conversationType: "personal" } })).toMatch(
      /^Hi, thanks for adding me\. I'm takewon\./,
    );
    const team = welcomeText({
      from: { name: "Maya Ortiz" },
      conversation: { conversationType: "channel" },
    });
    expect(team).toMatch(/^Maya Ortiz added takewon here\./);
    expect(team).toContain("Tag @takewon");
  });

  it("posts the welcome once, on a new install only, where it was added", async () => {
    const postMessage = vi.fn(async () => undefined);
    const adapter = { postMessage };
    const raw = { conversation: { conversationType: "personal" } };
    await welcomeOnInstall({ action: "add", channelId: "teams:a:b", raw, adapter });
    await welcomeOnInstall({ action: "add-upgrade", channelId: "teams:a:b", raw, adapter });
    await welcomeOnInstall({ action: "add", raw, adapter });
    expect(postMessage).toHaveBeenCalledOnce();
    expect(postMessage).toHaveBeenCalledWith("teams:a:b", {
      markdown: expect.stringContaining("thanks for adding me"),
    });
    // A failed post is logged, not thrown into Teams' webhook.
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    await welcomeOnInstall({
      action: "add",
      channelId: "teams:a:b",
      raw,
      adapter: { postMessage: async () => Promise.reject(new Error("offline")) },
    });
    expect(error).toHaveBeenCalled();
    error.mockRestore();
  });

  it("labels the agent's answers as AI generated, and sees installs before the Chat SDK", async () => {
    const stream = vi.fn(
      async (_id: string, _text: unknown, _options?: Record<string, unknown>) => undefined,
    );
    let given: Record<string, unknown> | undefined;
    const adapter = withStoreRules({
      stream,
      postMessage: vi.fn(async () => undefined),
      initialize: async (chat: never) => {
        given = chat;
      },
    });
    await adapter.stream?.("teams:a:b", [] as never, { fallbackStreamingPlaceholderText: "…" });
    expect(stream).toHaveBeenCalledWith("teams:a:b", [], {
      fallbackStreamingPlaceholderText: "…",
      aiGenerated: true,
    });

    const processInstalled = vi.fn();
    const chat = { processInstalled, getState: () => "state" };
    await adapter.initialize(chat as never);
    const event = {
      action: "add",
      channelId: "teams:a:b",
      raw: { conversation: { conversationType: "personal" } },
      adapter,
    };
    const waitUntil = vi.fn((_work: Promise<unknown>) => undefined);
    (given as { processInstalled: (e: unknown, o: unknown) => void }).processInstalled(event, {
      waitUntil,
    });
    expect(processInstalled).toHaveBeenCalledWith(event, { waitUntil });
    expect(waitUntil).toHaveBeenCalledOnce();
    await waitUntil.mock.calls[0][0];
    expect(adapter.postMessage).toHaveBeenCalledOnce();
    // Everything else on the chat instance is the chat instance's own.
    expect((given as { getState: () => string }).getState()).toBe("state");
  });

  it("shows typing until the answer, sending it again before Teams drops it", async () => {
    vi.useFakeTimers();
    const startTyping = vi.fn(async () => undefined);
    const stop = keepTyping({ startTyping });
    expect(startTyping).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(6_100);
    expect(startTyping).toHaveBeenCalledTimes(3);
    stop();
    vi.advanceTimersByTime(10_000);
    expect(startTyping).toHaveBeenCalledTimes(3);
    vi.useRealTimers();
    expect(keepTyping({})).toBeTypeOf("function");
  });

  it("types while it finds who wrote and while the agent answers", async () => {
    useTeamsDashboardForTests(async () => ADA);
    const t = { ...thread(), startTyping: vi.fn(async () => undefined) };
    await asTheTeamsWriter(
      t as never,
      message(),
      vi.fn(async () => undefined),
      context() as never,
    );
    expect(t.startTyping).toHaveBeenCalled();
  });
});
