// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, test, vi } from "vitest";

import type { PendingApproval } from "@/lib/agent-controller/events";
import type { UseAgentControllerChat } from "@/lib/agent-controller/use-agent-controller-chat";

import { ApprovalCards, partKey, TranscriptPart } from "./transcript";

afterEach(cleanup);

const gate = (id: string, extra: Partial<PendingApproval> = {}): PendingApproval => ({
  toolCallId: id,
  toolName: "create_automation",
  args: { name: "Podcast clips" },
  category: null,
  ...extra,
});

function controllerWith(fields: Record<string, unknown>) {
  return {
    approve: vi.fn().mockResolvedValue(undefined),
    respondToPlan: vi.fn(),
    activeMode: "chat",
    pendingPlan: null,
    transcript: { pendingApprovals: [], pendingApproval: null },
    ...fields,
  } as unknown as UseAgentControllerChat & {
    approve: ReturnType<typeof vi.fn>;
    respondToPlan: ReturnType<typeof vi.fn>;
  };
}

describe("approval cards", () => {
  test("one card per waiting call, each answering its own call", async () => {
    const controller = controllerWith({
      transcript: {
        pendingApprovals: [gate("a"), gate("b", { category: "edit" })],
        pendingApproval: gate("a"),
      },
    });
    render(<ApprovalCards controller={controller} />);
    const approves = screen.getAllByRole("button", { name: "Approve" });
    expect(approves).toHaveLength(2);
    expect(screen.getAllByRole("button", { name: "Always allow edit tools" })).toHaveLength(1);

    await userEvent.click(approves[1]);
    expect(controller.approve).toHaveBeenCalledWith("approve", "b");
    await userEvent.click(screen.getAllByRole("button", { name: "Reject" })[0]);
    expect(controller.approve).toHaveBeenCalledWith("decline", "a");
  });

  test("a card takes one answer at a time", async () => {
    let finish: () => void = () => {};
    const controller = controllerWith({
      approve: vi.fn(() => new Promise<void>((resolve) => (finish = resolve))),
      transcript: { pendingApprovals: [gate("a")], pendingApproval: gate("a") },
    });
    render(<ApprovalCards controller={controller} />);
    await userEvent.click(screen.getByRole("button", { name: "Approve" }));
    expect(screen.getByRole("button", { name: "Reject" }).hasAttribute("disabled")).toBe(true);
    expect(controller.approve).toHaveBeenCalledTimes(1);
    finish();
  });
});

describe("a part of an answer", () => {
  test("keys parts by message and place", () => {
    expect(partKey("m1", 3)).toBe("m1-3");
  });

  test("text is drawn as markdown", () => {
    const { container } = render(
      <TranscriptPart
        part={{ type: "text", text: "Made **3 clips**." } as never}
        resultsById={new Map()}
        controller={controllerWith({})}
      />,
    );
    expect(screen.getByText("3 clips")).toBeTruthy();
    expect(container.textContent).not.toContain("**");
  });

  test("a question or goal call draws nothing, since it has its own card", () => {
    const { container } = render(
      <TranscriptPart
        part={{ type: "tool_call", id: "q", name: "ask_user", args: {} } as never}
        resultsById={new Map()}
        controller={controllerWith({})}
      />,
    );
    expect(container.textContent).toBe("");
  });

  test("a submitted plan can be approved while it waits", async () => {
    const controller = controllerWith({ pendingPlan: { toolCallId: "p1" } });
    render(
      <TranscriptPart
        part={
          {
            type: "tool_call",
            id: "p1",
            name: "submit_plan",
            args: { plan: "# Cut the podcast\n\n1. Find the best minutes" },
          } as never
        }
        resultsById={new Map()}
        controller={controller}
      />,
    );
    expect(screen.getByText("Cut the podcast")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Approve plan" }));
    expect(controller.respondToPlan).toHaveBeenCalledWith("approved");
    expect(screen.getByText("Plan approved.")).toBeTruthy();
  });
});
