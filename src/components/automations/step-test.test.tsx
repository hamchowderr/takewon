import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, test, vi } from "vitest";

import { actionOf, answerQuery, mutationOf } from "@/test/convex";
import { renderInApp } from "@/test/render";

import { StepTest } from "./step-test";

const AUTOMATION = "a_1" as Id<"automations">;
const NODE = {
  id: "caption",
  kind: "step" as const,
  stepId: "video-caption",
  input: { video_url: "{{steps.trim.url}}" },
};
const CLIP = "https://files.example/out/caption-1.mp4";

function testRun(step: Record<string, unknown>) {
  return {
    _id: "run_9",
    testOf: "Caption video",
    startedWith: "short-teaser.mp4",
    steps: [
      {
        _id: "s1",
        nodeId: "caption",
        status: "done",
        outputs: [],
        facts: [],
        retries: 0,
        retryAt: null,
        startedAt: 1000,
        finishedAt: 5000,
        jobs: [],
        ...step,
      },
    ],
  };
}

function show(runId?: string, onStarted = vi.fn()) {
  return renderInApp(
    <StepTest
      automationId={AUTOMATION}
      node={NODE}
      runId={runId as Id<"runs"> | undefined}
      onStarted={onStarted}
    />,
  );
}

describe("testing one step from its panel", () => {
  test("picking an uploaded file tests the step as it is in the editor", async () => {
    answerQuery(api.library.storage.get, { bucket: "media" });
    answerQuery(api.library.storage.listUploads, [
      { _id: "u1", fileName: "short-teaser.mp4", size: 1000, status: "ready" },
    ]);
    actionOf(api.library.storage.linkFor).mockResolvedValue(
      "https://files.example/short-teaser.mp4",
    );
    mutationOf(api.automations.automationTries.testStep).mockResolvedValue("run_9");
    const onStarted = vi.fn();
    show(undefined, onStarted);

    fireEvent.click(screen.getByRole("button", { name: "Test" }));
    const dialog = screen.getByRole("dialog", { name: "Test this step on one file" });
    expect(within(dialog).queryByRole("button", { name: /Run without a file/ })).toBeNull();
    fireEvent.click(within(dialog).getByRole("button", { name: /short-teaser\.mp4/ }));

    await waitFor(() => expect(onStarted).toHaveBeenCalledWith("run_9"));
    expect(mutationOf(api.automations.automationTries.testStep)).toHaveBeenCalledWith({
      automationId: AUTOMATION,
      node: { ...NODE, position: { x: 0, y: 0 } },
      fileUrl: "https://files.example/short-teaser.mp4",
    });
  });

  test("while it works, it says so and cannot be started twice", () => {
    answerQuery(api.automations.runs.get, testRun({ status: "running", finishedAt: null }));
    show("run_9");
    expect(screen.getByText("Working on it. This updates by itself.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Test again" }).hasAttribute("disabled")).toBe(true);
  });

  test("when done, it shows what the step made and found out", () => {
    answerQuery(
      api.automations.runs.get,
      testRun({ outputs: [CLIP], facts: [{ label: "Duration", value: "8" }] }),
    );
    show("run_9");
    expect(screen.getByRole("region", { name: "Test this step" }).textContent).toContain(
      "On short-teaser.mp4, took 4s",
    );
    expect(screen.getByText("Duration")).toBeTruthy();
    const files = screen.getByRole("list", { name: "Files from the test" });
    expect(within(files).getByText("caption-1.mp4")).toBeTruthy();
    expect(screen.getByRole("link", { name: /Open the test run/ }).getAttribute("href")).toBe(
      "/automations/a_1/runs/run_9",
    );
  });

  test("when it fails, it shows why", () => {
    answerQuery(
      api.automations.runs.get,
      testRun({ status: "failed", error: "Connect a toolkit first." }),
    );
    show("run_9");
    expect(screen.getByText("Connect a toolkit first.")).toBeTruthy();
  });
});

describe("testing an Agent step", () => {
  const AGENT = {
    id: "agent",
    kind: "agent" as const,
    input: {
      prompt: "Keep the best clip.",
      tools: [
        {
          type: "step:video-trim",
          name: "trim_video",
          whenToUse: "When it runs long.",
          fixed: {},
          decides: ["end"],
          maxUses: 2,
          askFirst: false,
        },
        {
          type: "step:storage-upload-s3",
          name: "upload_to_s3",
          whenToUse: "When it is ready.",
          fixed: {},
          decides: ["filename"],
          maxUses: 1,
          askFirst: false,
        },
      ],
    },
  };

  test("shows the answer, the tools used, what was not sent and the spend", () => {
    answerQuery(
      api.automations.runs.get,
      testRun({
        nodeId: "agent",
        answer: { post: "The one rule I keep.", score: 8, ready: true },
        toolUses: { trim_video: 2, upload_to_s3: 1 },
        wouldSend: [{ tool: "upload_to_s3", input: { file: "clip.mp4", filename: "keep.mp4" } }],
        aiSpent: 12_000,
      }),
    );
    renderInApp(
      <StepTest
        automationId={AUTOMATION}
        node={AGENT}
        runId={"run_9" as Id<"runs">}
        onStarted={vi.fn()}
      />,
    );

    expect(screen.getByText(/Nothing is sent out of takewon and nobody is asked/)).toBeVisible();
    const answer = screen.getByRole("region", { name: "The agent's answer" });
    expect(within(answer).getByText("The one rule I keep.")).toBeVisible();
    expect(within(answer).getByText("8")).toBeVisible();
    expect(within(answer).getByText("Yes")).toBeVisible();
    const used = screen.getByRole("region", { name: "Tools the agent used" });
    expect(within(used).getByText("Trim video, 2 times")).toBeVisible();
    expect(within(used).getByText("Upload to S3, 1 time")).toBeVisible();
    const notSent = screen.getByRole("region", { name: "Not sent in a test" });
    expect(within(notSent).getByText("Upload to S3 would have run with:")).toBeVisible();
    expect(within(notSent).getByText("keep.mp4")).toBeVisible();
    expect(screen.getByText(/^AI \$/)).toBeVisible();
    expect(screen.queryByText("Finished, with nothing to show.")).toBeNull();
  });
});

describe("testing a step with a past run", () => {
  const PAST = [
    { runId: "run_4", startedAt: Date.UTC(2026, 11, 4, 18, 0), startedWith: "episode-12.mp4" },
  ];

  test("with no past run that reached the step, only the file test is offered", () => {
    answerQuery(api.automations.runs.reachedStep, []);
    show();
    expect(screen.queryByRole("button", { name: "Use a Past Run" })).toBeNull();
    expect(
      screen.getByText("Runs just this step on one file. Nothing after it runs."),
    ).toBeTruthy();
  });

  test("picking a past run tests the step as it is in the editor with that run's steps", async () => {
    answerQuery(api.automations.runs.reachedStep, PAST);
    mutationOf(api.automations.automationTries.testStepFromRun).mockResolvedValue("run_10");
    const onStarted = vi.fn();
    show(undefined, onStarted);

    fireEvent.click(screen.getByRole("button", { name: "Use a Past Run" }));
    const dialog = screen.getByRole("dialog", { name: "Test this step with a past run" });
    fireEvent.click(within(dialog).getByRole("button", { name: /episode-12\.mp4/ }));

    await waitFor(() => expect(onStarted).toHaveBeenCalledWith("run_10"));
    expect(mutationOf(api.automations.automationTries.testStepFromRun)).toHaveBeenCalledWith({
      automationId: AUTOMATION,
      node: { ...NODE, position: { x: 0, y: 0 } },
      runId: "run_4",
    });
  });

  test("a run that cannot be used says why", async () => {
    answerQuery(api.automations.runs.reachedStep, PAST);
    mutationOf(api.automations.automationTries.testStepFromRun).mockRejectedValue({
      data: { message: "That run did not finish the steps before this one." },
    });
    show();
    fireEvent.click(screen.getByRole("button", { name: "Use a Past Run" }));
    fireEvent.click(screen.getByRole("button", { name: /episode-12\.mp4/ }));
    expect(
      await screen.findByText("That run did not finish the steps before this one."),
    ).toBeTruthy();
  });

  test("the result is the tested step's, and says it used a past run", () => {
    answerQuery(api.automations.runs.get, {
      ...testRun({ outputs: [CLIP] }),
      testNode: "caption",
      testFrom: "run_4",
      steps: [
        {
          ...testRun({}).steps[0],
          _id: "s0",
          nodeId: "trim",
          outputs: ["https://files.example/t.mp4"],
        },
        { ...testRun({}).steps[0], outputs: [CLIP] },
      ],
    });
    show("run_9");
    const region = screen.getByRole("region", { name: "Test this step" });
    expect(region.textContent).toContain("with what a past run made before it");
    const files = screen.getByRole("list", { name: "Files from the test" });
    expect(within(files).getByText("caption-1.mp4")).toBeTruthy();
    expect(within(files).queryByText("t.mp4")).toBeNull();
  });
});

describe("testing with an earlier step's test", () => {
  test("a test of an earlier step is offered by the step's name", () => {
    answerQuery(api.automations.runs.reachedStep, [
      {
        runId: "run_5",
        startedAt: Date.UTC(2026, 11, 5, 18, 0),
        startedWith: "episode-12.mp4",
        testOf: "Write the post",
      },
    ]);
    show();
    fireEvent.click(screen.getByRole("button", { name: "Use a Past Run" }));
    const list = screen.getByRole("list", { name: "Past runs" });
    expect(within(list).getByText("Test of Write the post")).toBeTruthy();
    expect(within(list).getByText(/, on episode-12\.mp4$/)).toBeTruthy();
  });
});
