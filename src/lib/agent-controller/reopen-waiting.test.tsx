import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useAgentControllerChat } from "./use-agent-controller-chat";

const sse = (events: unknown[]) =>
  new Response(events.map((e) => `data: ${JSON.stringify(e)}\n\n`).join(""), {
    headers: { "content-type": "text/event-stream" },
  });

const question = {
  type: "tool_suspended",
  toolCallId: "ask-1",
  toolName: "ask_user",
  args: {},
  suspendPayload: { question: "Which lessons should I use?" },
};
const approval = {
  type: "tool_approval_required",
  toolCallId: "gate-1",
  toolName: "create_automation",
  args: { name: "Zoom lessons" },
};

/** Stubs the agent routes; `pending` is what the reopened chat is waiting on. */
function stubRoutes(pending: unknown[], approveStream: unknown[] = []) {
  const calls: Array<{ url: string; body: Record<string, unknown> }> = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      calls.push({ url, body: init?.body ? JSON.parse(String(init.body)) : {} });
      if (url.endsWith("/messages")) {
        return Response.json({
          messages: [{ id: "u1", role: "user", parts: [{ type: "text", text: "Chapters please" }] }],
        });
      }
      if (url.endsWith("/pending")) return Response.json({ running: false, events: pending });
      if (url.includes("/approve")) return sse(approveStream);
      return Response.json({});
    }),
  );
  return calls;
}

/**
 * A chat reopened after a reload (dash-irr2.9) shows what the agent is waiting on, and
 * answering it carries the chat on.
 */
describe("reopening a chat the agent is waiting in", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("shows the waiting question again", async () => {
    stubRoutes([question]);
    const { result } = renderHook(() => useAgentControllerChat());
    await act(() => result.current.openThread("t-1"));
    expect(result.current.pendingSuspension).toMatchObject({ toolCallId: "ask-1" });
    expect(result.current.transcript.messages).toHaveLength(1);
  });

  it("shows the waiting approval again and streams the rest of the run once approved", async () => {
    const calls = stubRoutes(
      [approval],
      [
        { type: "tool_end", toolCallId: "gate-1", result: { ok: true } },
        {
          type: "message_start",
          message: { id: "a2", role: "assistant", content: [{ type: "text", text: "Made it." }] },
        },
        { type: "agent_end", reason: "complete" },
        { type: "__done__" },
      ],
    );
    const { result } = renderHook(() => useAgentControllerChat());
    await act(() => result.current.openThread("t-1"));
    expect(result.current.transcript.pendingApproval).toMatchObject({ toolCallId: "gate-1" });

    await act(() => result.current.approve("approve", "gate-1"));

    const sent = calls.find((c) => c.url.includes("/approve"));
    expect(sent?.body).toMatchObject({
      decision: "approve",
      toolCallId: "gate-1",
      threadId: "t-1",
      stream: true,
    });
    await waitFor(() => expect(result.current.status).toBe("ready"));
    expect(result.current.transcript.pendingApproval).toBeNull();
    expect(result.current.transcript.messages.map((m) => m.id)).toContain("a2");
  });

  it("answers a live card without asking for a stream", async () => {
    const calls = stubRoutes([]);
    const { result } = renderHook(() => useAgentControllerChat());
    await act(() => result.current.openThread("t-1"));
    await act(() => result.current.approve("approve", "live-gate"));
    const sent = calls.find((c) => c.url.includes("/approve"));
    expect(sent?.body.stream).toBeUndefined();
  });
});
