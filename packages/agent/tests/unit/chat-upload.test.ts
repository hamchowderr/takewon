import { getFunctionName } from "convex/server";
import { afterEach, describe, expect, it } from "vitest";
import { chatRefOf, sendUploadPage } from "../../src/mastra/takewon/chat-upload";
import { type DashClient, useDashClientForTests } from "../../src/mastra/takewon/convex";
import { forgetSessions, rememberSession } from "../../src/mastra/takewon/session-store";
import {
  TAKEWON_INSTRUCTIONS,
  TAKEWON_READ_TOOLS,
  takewonTools,
} from "../../src/mastra/takewon/tools";

/**
 * Files in the chat apps come through an upload page: the agent asks the dashboard to post
 * one in the chat it was asked in (the dashboard posts the button the app's own way).
 */
type Call = { name: string; args: Record<string, unknown> };
let calls: Call[] = [];

function standIn() {
  calls = [];
  useDashClientForTests(
    () =>
      ({
        query: async () => null,
        action: async () => null,
        mutation: async (ref: never, args: Record<string, unknown>) => {
          calls.push({ name: getFunctionName(ref), args });
          return { url: "https://dash.test/upload/abc", expiresAt: 1, app: "slack" };
        },
      }) as unknown as DashClient,
  );
}

// biome-ignore lint/suspicious/noExplicitAny: a tool's context is wide; this tool reads only agent.resourceId
const run = (resourceId: string) => sendUploadPage.execute?.({}, { agent: { resourceId } } as any);

afterEach(() => {
  useDashClientForTests();
  forgetSessions();
});

describe("send_upload_page", () => {
  it("asks the dashboard to post the page in the chat it is asked in", async () => {
    standIn();
    const resourceId = "channel:slack:C0VIDEO:1700000000.0100";
    rememberSession(resourceId, { convexToken: "t", organizationId: "team_1", automationId: null });
    const result = (await run(resourceId)) as { sent: boolean; note: string };
    expect(calls).toEqual([
      {
        name: "chatUploads:makeLink",
        args: { organizationId: "team_1", chatRef: "slack:C0VIDEO:1700000000.0100" },
      },
    ]);
    expect(result.sent).toBe(true);
    // The agent never pastes the address: the button is the way in.
    expect(result.note).not.toContain("https://");
  });

  it("is not for the dashboard, which has its own upload", async () => {
    standIn();
    const result = (await run("user_1~team_1")) as { sent: boolean; note: string };
    expect(result.sent).toBe(false);
    expect(result.note).toContain("Upload in the Library");
    expect(calls).toEqual([]);
  });

  it("knows a chat app's thread from anything else", () => {
    expect(chatRefOf("channel:telegram:123")).toBe("telegram:123");
    expect(chatRefOf("channel:teams:abc:def")).toBe("teams:abc:def");
    expect(chatRefOf("channel:discord:@me:1")).toBe("discord:@me:1");
    expect(chatRefOf("user_1~team_1")).toBeNull();
    expect(chatRefOf("channel:web:1")).toBeNull();
    expect(chatRefOf(undefined)).toBeNull();
  });

  it("is one of the agent's tools, runs without an approval card, and the agent is told when to use it", () => {
    expect(takewonTools.send_upload_page).toBe(sendUploadPage);
    expect(TAKEWON_READ_TOOLS).toContain("send_upload_page");
    expect(TAKEWON_INSTRUCTIONS).toContain("send_upload_page");
  });
});
