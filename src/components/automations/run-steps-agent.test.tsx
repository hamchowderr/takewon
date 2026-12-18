import { fireEvent, screen, within } from "@testing-library/react";
import { describe, expect, test, vi } from "vitest";

import { renderInApp } from "@/test/render";

import { type RunDetails, RunSteps } from "./run-steps";

import { AT, run, step } from "./run-steps.test-utils";

describe("what happened in a run", () => {
  describe("an Agent step waiting on a tool that asks first", () => {
    const ask = {
      tool: "trim_video",
      title: "Trim Video",
      files: ["interview cut.mp4"],
      settings: [
        {
          name: "start",
          label: "start",
          value: "00:00:00",
          mayChange: false,
          type: "text",
          choices: [],
        },
        {
          name: "end",
          label: "end",
          value: "00:00:30",
          mayChange: true,
          type: "text",
          choices: [],
        },
      ],
    };
    const waiting = () =>
      run({
        status: "waiting",
        nodes: [
          { id: "agent", kind: "agent", input: { prompt: "Trim it." }, position: { x: 0, y: 0 } },
        ],
        steps: [
          step({
            nodeId: "agent",
            status: "waiting_approval",
            finishedAt: undefined,
            toolAsk: ask,
            approval: {
              asked: [],
              forYou: false,
              mayDecide: true,
              decideBy: null,
              whenTimeUp: "reject",
              decidedBy: null,
              decidedAutomatically: false,
            },
          } as Partial<RunDetails["steps"][number]> & { nodeId: string }),
        ],
      } as Partial<RunDetails>);

    test("shows what the agent wants and approves with the person's change", () => {
      const onDecide = vi.fn();
      renderInApp(<RunSteps run={waiting()} highlighted={null} busy={false} onDecide={onDecide} />);
      expect(
        screen.getByText("Waiting for someone to approve a tool the agent wants to use."),
      ).toBeTruthy();
      const card = screen.getByText(/The agent wants to use/).closest("[data-tool-ask]")!;
      expect(card.textContent).toContain("Trim Video");
      expect(card.textContent).toContain("interview cut.mp4");
      // The fixed setting is only shown; the agent's choice can be changed.
      expect(card.textContent).toContain("Start: 00:00:00");
      expect(screen.queryByLabelText("Start")).toBeNull();
      const end = screen.getByLabelText("End") as HTMLInputElement;
      expect(end.value).toBe("00:00:30");
      fireEvent.change(end, { target: { value: "00:00:20" } });
      fireEvent.click(screen.getByRole("button", { name: "Approve" }));
      expect(onDecide).toHaveBeenCalledWith("s_agent", true, { edits: { end: "00:00:20" } });
      // No plain Reject: saying no goes through the reason box.
      expect(screen.queryByRole("button", { name: "Reject" })).toBeNull();
    });

    test("says no with a reason", () => {
      const onDecide = vi.fn();
      renderInApp(<RunSteps run={waiting()} highlighted={null} busy={false} onDecide={onDecide} />);
      fireEvent.click(screen.getByRole("button", { name: "Say No" }));
      fireEvent.change(screen.getByLabelText("Why Not"), {
        target: { value: "Keep the full answer." },
      });
      fireEvent.click(screen.getByRole("button", { name: "Say No" }));
      expect(onDecide).toHaveBeenCalledWith("s_agent", false, { reason: "Keep the full answer." });
    });

    test("approving without changes sends nothing extra", () => {
      const onDecide = vi.fn();
      renderInApp(<RunSteps run={waiting()} highlighted={null} busy={false} onDecide={onDecide} />);
      fireEvent.click(screen.getByRole("button", { name: "Approve" }));
      expect(onDecide).toHaveBeenCalledWith("s_agent", true, {});
    });
  });

  describe("an Agent step once per file", () => {
    const APPROVAL = {
      asked: [],
      forYou: false,
      mayDecide: true,
      decideBy: null,
      whenTimeUp: "reject",
      decidedBy: null,
      decidedAutomatically: false,
    };
    function file(n: number, over: Record<string, unknown>) {
      return {
        _id: `f_${n}`,
        file: `part ${n}.mp4`,
        url: `https://files.example/in/part%20${n}.mp4`,
        status: "done",
        error: null,
        startedAt: AT,
        finishedAt: AT + 5_000,
        retries: 0,
        retryAt: null,
        aiSpent: null,
        answer: null,
        toolUses: null,
        wouldSend: null,
        approval: null,
        toolAsk: null,
        ...over,
      };
    }
    const perFile = (status: string, files: Record<string, unknown>[]) =>
      run({
        status: status === "running" ? "waiting" : "done",
        nodes: [
          {
            id: "agent",
            kind: "agent",
            input: { prompt: "Describe it." },
            position: { x: 0, y: 0 },
          },
        ],
        steps: [
          step({ nodeId: "agent", status, stage: "files", files } as Partial<
            RunDetails["steps"][number]
          > & { nodeId: string }),
        ],
      } as Partial<RunDetails>);

    test("lists each file with its answer", () => {
      renderInApp(
        <RunSteps
          run={perFile("done", [
            file(1, { answer: { text: "A calm opener." } }),
            file(2, { status: "failed", error: "The agent did not answer." }),
          ])}
          highlighted={null}
          busy={false}
          onDecide={vi.fn()}
        />,
      );
      expect(screen.getByText("Answered for 1 of 2 files.")).toBeTruthy();
      const list = screen.getByRole("region", { name: "Each file" });
      const items = within(list).getAllByRole("listitem");
      expect(items.map((one) => one.getAttribute("data-agent-file"))).toEqual(["done", "failed"]);
      expect(items[0].textContent).toContain("part 1.mp4");
      expect(items[0].textContent).toContain("A calm opener.");
      expect(items[1].textContent).toContain("The agent did not answer.");
    });

    test("a file waiting on a person is decided from its own card", () => {
      const onDecide = vi.fn();
      renderInApp(
        <RunSteps
          run={perFile("running", [
            file(1, {
              status: "waiting_approval",
              finishedAt: null,
              approval: APPROVAL,
              toolAsk: {
                tool: "trim_video",
                title: "Trim Video",
                files: ["part 1.mp4"],
                settings: [],
              },
            }),
            file(2, { status: "pending", startedAt: null, finishedAt: null }),
          ])}
          highlighted={null}
          busy={false}
          onDecide={onDecide}
        />,
      );
      expect(
        screen.getByText(
          "Waiting for someone to approve a tool the agent wants to use, for 1 file.",
        ),
      ).toBeTruthy();
      expect(screen.getByText("Waiting its turn.")).toBeTruthy();
      fireEvent.click(screen.getByRole("button", { name: "Approve" }));
      expect(onDecide).toHaveBeenCalledWith("f_1", true, {});
    });
  });
});

describe("what an Agent step did", () => {
  const TOOLS = [{ name: "trim_video", type: "step:video-trim" }];
  const agentRun = (over: Record<string, unknown>, status = "done") =>
    run({
      nodes: [
        {
          id: "agent",
          kind: "agent",
          input: { prompt: "Trim it.", tools: TOOLS },
          position: { x: 0, y: 0 },
        },
      ],
      steps: [
        step({
          nodeId: "agent",
          status,
          answer: { text: "Trimmed to 30 seconds." },
          aiSpent: 20_000,
          agentLog: null,
          agentRan: null,
          agentTraceId: null,
          ...over,
        } as Partial<RunDetails["steps"][number]> & { nodeId: string }),
      ],
    } as Partial<RunDetails>);
  const asked = (at: number, outcome: string, more: Record<string, unknown> = {}) => ({
    kind: "asked",
    at,
    ms: 3_000,
    outcome,
    rounds: 2,
    model: "anthropic/claude-haiku-5-5",
    spent: 10_000,
    ...more,
  });

  test("a finished step: its answer, a summary, and each call and tool with what it made", () => {
    renderInApp(
      <RunSteps
        run={agentRun({
          agentLog: [
            asked(AT, "paused"),
            {
              kind: "tool",
              tool: "trim_video",
              at: AT + 3_000,
              ms: 12_000,
              outcome: "done",
              jobs: [
                { _id: "j_1", status: "done", outputs: ["https://files.example/out/trim.mp4"] },
              ],
            },
            asked(AT + 15_000, "answered", { rounds: 1 }),
          ],
          agentRan: { teamVersion: 4, automationVersion: 3, model: "anthropic/claude-haiku-5-5" },
          agentTraceId: "4bf92f3577b34da6a3ce929d0e0e4736",
        })}
        highlighted={null}
        busy={false}
        onDecide={vi.fn()}
      />,
    );
    const history = screen.getByRole("region", { name: "What the agent did" });
    expect(screen.getByText("Trimmed to 30 seconds.")).toBeTruthy();
    expect(
      within(history).getByText(
        "2 calls to the agent, 3 rounds · Thinking 6s · Tools 12s · AI $0.02",
      ),
    ).toBeTruthy();
    fireEvent.click(within(history).getByText("Show what the agent did"));
    const entries = within(history).getAllByRole("listitem");
    expect(entries.map((one) => one.getAttribute("data-agent-entry"))).toEqual([
      "paused",
      "tool-done",
      "answered",
    ]);
    expect(entries[0].textContent).toBe("The agent asked to use Trim video after 2 rounds, 3s.");
    expect(entries[1].textContent).toContain("Trim video ran in 12s.");
    expect(within(entries[1]).getByRole("link", { name: "trim.mp4" })).toBeTruthy();
    expect(entries[2].textContent).toBe("The agent answered after 1 round, 3s.");
    expect(
      within(history).getByText(
        "Ran with Team agent version 4 · Automation version 3 · Claude Haiku 5.5",
      ),
    ).toBeTruthy();
    expect(within(history).getByText("4bf92f3577b34da6a3ce929d0e0e4736")).toBeTruthy();
  });

  test("a failed step and a tool someone said no to", () => {
    renderInApp(
      <RunSteps
        run={agentRun(
          {
            answer: null,
            error: "The agent did not answer.",
            agentLog: [
              asked(AT, "paused"),
              {
                kind: "tool",
                tool: "trim_video",
                at: AT + 3_000,
                ms: 60_000,
                outcome: "failed",
                decided: "declined",
                error: "A person said no.",
                jobs: [],
              },
              asked(AT + 63_000, "failed", {
                rounds: undefined,
                error: "The agent did not answer.",
              }),
            ],
          },
          "failed",
        )}
        highlighted={null}
        busy={false}
        onDecide={vi.fn()}
      />,
    );
    const history = screen.getByRole("region", { name: "What the agent did" });
    fireEvent.click(within(history).getByText("Show what the agent did"));
    const entries = within(history).getAllByRole("listitem");
    expect(entries[1].textContent).toBe("Someone said no to Trim video.");
    expect(entries[2].textContent).toBe("No answer from the agent, 3s. The agent did not answer.");
  });

  test("a step with no history shows none", () => {
    renderInApp(
      <RunSteps run={agentRun({}, "running")} highlighted={null} busy={false} onDecide={vi.fn()} />,
    );
    expect(screen.queryByRole("region", { name: "What the agent did" })).toBeNull();
  });
});
