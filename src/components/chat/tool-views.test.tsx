// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { api } from "@convex/_generated/api";
import { TeamContext } from "@/lib/team-context";
import { actionOf, answerQuery } from "@/test/convex";
import { afterEach, describe, expect, test, vi } from "vitest";

import {
  AskUserPrompt,
  GoalCard,
  hasWorkspaceView,
  isWorkspaceTool,
  StepTrace,
  WorkspaceTool,
} from "./tool-views";

afterEach(cleanup);

describe("a question the agent asks", () => {
  test("with no choices takes a typed answer on Enter", async () => {
    const onAnswer = vi.fn();
    render(
      <AskUserPrompt
        suspension={{ toolCallId: "c1", toolName: "ask_user", question: "Which video?" }}
        onAnswer={onAnswer}
      />,
    );
    expect(screen.getByText("Which video?")).toBeTruthy();
    const box = screen.getByPlaceholderText("Type your answer…");
    expect(document.activeElement).toBe(box);
    expect(screen.getByRole("button", { name: "Send" }).hasAttribute("disabled")).toBe(true);
    await userEvent.type(box, "  the podcast  {Enter}");
    expect(onAnswer).toHaveBeenCalledWith("the podcast", "c1");
  });

  test("with choices answers on the first click", async () => {
    const onAnswer = vi.fn();
    render(
      <AskUserPrompt
        suspension={{
          toolCallId: "c2",
          toolName: "ask_user",
          question: "Which shape?",
          options: [{ label: "Tall" }, { label: "Square" }],
        }}
        onAnswer={onAnswer}
      />,
    );
    await userEvent.click(screen.getByRole("button", { name: "Square" }));
    expect(onAnswer).toHaveBeenCalledWith("Square", "c2");
  });

  test("with several allowed sends every picked choice", async () => {
    const onAnswer = vi.fn();
    render(
      <AskUserPrompt
        suspension={{
          toolCallId: "c3",
          toolName: "ask_user",
          question: "Which networks?",
          selectionMode: "multi_select",
          options: [{ label: "TikTok" }, { label: "YouTube" }, { label: "Instagram" }],
        }}
        onAnswer={onAnswer}
      />,
    );
    const send = screen.getByRole("button", { name: "Send" });
    expect(send.hasAttribute("disabled")).toBe(true);
    await userEvent.click(screen.getByRole("button", { name: "TikTok" }));
    await userEvent.click(screen.getByRole("button", { name: "Instagram" }));
    expect(screen.getByRole("button", { name: "TikTok" }).getAttribute("aria-pressed")).toBe("true");
    await userEvent.click(screen.getByRole("button", { name: "Send (2)" }));
    expect(onAnswer).toHaveBeenCalledWith(["TikTok", "Instagram"], "c3");
  });

  test("with choices still takes a typed answer, for a file that isn't offered", async () => {
    const onAnswer = vi.fn();
    render(
      <AskUserPrompt
        suspension={{
          toolCallId: "c4",
          toolName: "ask_user",
          question: "Which recordings should I use?",
          selectionMode: "multi_select",
          options: [
            { label: "lesson-12.mp4", description: "video, 41 min" },
            { label: "lesson-11.mp4", description: "video, 38 min" },
          ],
        }}
        onAnswer={onAnswer}
      />,
    );
    // The choices are there, and so is a box to type into.
    expect(screen.getByRole("button", { name: "lesson-12.mp4" })).toBeTruthy();
    const box = screen.getByPlaceholderText("Or type your own answer…");
    const sendTyped = screen.getByRole("button", { name: "Send typed answer" });
    expect(sendTyped.hasAttribute("disabled")).toBe(true);
    await userEvent.type(box, "the one from last Tuesday{Enter}");
    expect(onAnswer).toHaveBeenCalledWith("the one from last Tuesday", "c4");
  });

  test("a single-choice question also has the box, and a click still answers", async () => {
    const onAnswer = vi.fn();
    render(
      <AskUserPrompt
        suspension={{
          toolCallId: "c5",
          toolName: "ask_user",
          question: "Which file?",
          options: [{ label: "talk.mp4" }],
        }}
        onAnswer={onAnswer}
      />,
    );
    expect(screen.getByPlaceholderText("Or type your own answer…")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "talk.mp4" }));
    expect(onAnswer).toHaveBeenCalledWith("talk.mp4", "c5");
  });
});

describe("a question about which of the team's files to use", () => {
  const upload = (id: string, fileName: string, contentType: string, duration?: number) => ({
    _id: id,
    _creationTime: 1,
    fileName,
    key: `Uploads/${fileName}`,
    contentType,
    size: 1000,
    status: "ready",
    purpose: null,
    source: null,
    sourceUrl: null,
    sharedBy: null,
    details: duration ? { duration } : null,
    libraryItemId: null,
    transcript: null,
  });
  const ask = (onAnswer: (answer: string | string[], id?: string) => void, multi = true) =>
    render(
      <TeamContext.Provider value={{ id: "team_1", name: "Clear Path Coaching" }}>
        <AskUserPrompt
          suspension={{
            toolCallId: "f1",
            toolName: "ask_user",
            question: "Which recordings should I use?",
            ...(multi ? { selectionMode: "multi_select" as const } : {}),
            options: [{ label: "lesson-12.mp4" }, { label: "cover.png" }],
          }}
          onAnswer={onAnswer}
        />
      </TeamContext.Provider>,
    );

  test("shows each file itself, with its length, and sends the picked names", async () => {
    answerQuery(api.library.storage.listUploads, [
      upload("up_new", "lesson-12.mp4", "video/mp4", 2460),
      upload("up_old", "lesson-12.mp4", "video/mp4", 30),
      upload("up_png", "cover.png", "image/png", 6),
    ]);
    actionOf(api.library.storage.previewLinks).mockResolvedValue([
      { uploadId: "up_new", url: "https://r2.example/lesson-12.mp4" },
      { uploadId: "up_png", url: "https://r2.example/cover.png" },
    ]);
    const onAnswer = vi.fn();
    ask(onAnswer);
    // The newest file of that name: its opening frame and its 41 minutes.
    const video = await screen.findByTestId("upload-frame-video");
    expect(video.getAttribute("src")).toBe("https://r2.example/lesson-12.mp4#t=0.1");
    expect(screen.getByTestId("upload-frame-image").getAttribute("src")).toBe(
      "https://r2.example/cover.png",
    );
    expect(screen.getByText("41m 0s")).toBeTruthy();
    // A picture has no length to show.
    expect(screen.getAllByText(/^\d+m \d+s$|^\d+s$/)).toHaveLength(1);
    expect(actionOf(api.library.storage.previewLinks)).toHaveBeenCalledWith({
      organizationId: "team_1",
      uploadIds: ["up_new", "up_png"],
    });
    await userEvent.click(screen.getByRole("button", { name: "lesson-12.mp4" }));
    expect(screen.getByRole("button", { name: "lesson-12.mp4" }).getAttribute("aria-pressed")).toBe(
      "true",
    );
    await userEvent.click(screen.getByRole("button", { name: "Send (1)" }));
    expect(onAnswer).toHaveBeenCalledWith(["lesson-12.mp4"], "f1");
  });

  test("a single-choice file question answers on the first click", async () => {
    answerQuery(api.library.storage.listUploads, [
      upload("up_new", "lesson-12.mp4", "video/mp4", 2460),
      upload("up_png", "cover.png", "image/png"),
    ]);
    actionOf(api.library.storage.previewLinks).mockResolvedValue([]);
    const onAnswer = vi.fn();
    ask(onAnswer, false);
    await userEvent.click(screen.getByRole("button", { name: "cover.png" }));
    expect(onAnswer).toHaveBeenCalledWith("cover.png", "f1");
  });

  test("keeps plain choices when one choice isn't a file of the team's", () => {
    answerQuery(api.library.storage.listUploads, [upload("up_png", "cover.png", "image/png")]);
    ask(vi.fn());
    expect(screen.queryByTestId("upload-frame-image")).toBeNull();
    expect(screen.getByRole("button", { name: "lesson-12.mp4" })).toBeTruthy();
  });
});

describe("the goal card", () => {
  test("shows the objective and how far through the budget it is", () => {
    render(<GoalCard goal={{ objective: "Cut five clips", iteration: 2, maxRuns: 4 }} />);
    expect(screen.getByText("Cut five clips")).toBeTruthy();
    expect(screen.getByText("Working…")).toBeTruthy();
    expect(screen.getByText("2 / 4")).toBeTruthy();
  });

  test("says when it passed, waits for the person, or ran out of runs", () => {
    const { rerender } = render(<GoalCard goal={{ objective: "x", passed: true }} />);
    expect(screen.getByText("Passed")).toBeTruthy();
    rerender(<GoalCard goal={{ objective: "x", waitingForUser: true }} />);
    expect(screen.getByText("Waiting for you")).toBeTruthy();
    rerender(<GoalCard goal={{ objective: "x", maxRunsReached: true }} />);
    expect(screen.getByText("Budget reached")).toBeTruthy();
  });

  test("can be cleared", async () => {
    const onClear = vi.fn();
    render(<GoalCard goal={{ objective: "x" }} onClear={onClear} />);
    await userEvent.click(screen.getByRole("button", { name: "Clear goal" }));
    expect(onClear).toHaveBeenCalledTimes(1);
  });
});

describe("workspace tools", () => {
  test("only the ones with their own view are drawn specially", () => {
    expect(isWorkspaceTool("mastra_workspace_read_file")).toBe(true);
    expect(isWorkspaceTool("create_automation")).toBe(false);
    expect(hasWorkspaceView("mastra_workspace_execute_command")).toBe(true);
    expect(hasWorkspaceView("mastra_workspace_mkdir")).toBe(false);
  });

  test("a tool without its own view draws nothing", () => {
    const { container } = render(
      <WorkspaceTool toolName="mastra_workspace_mkdir" input={{ path: "a" }} output="ok" />,
    );
    expect(container.textContent).toBe("");
  });

  test("a file listing shows every file", () => {
    render(
      <WorkspaceTool
        toolName="mastra_workspace_list_files"
        input={{}}
        output={"src\n\tapp.ts\nREADME.md\n1 directory, 2 files"}
      />,
    );
    expect(screen.getByText("app.ts")).toBeTruthy();
    expect(screen.getByText("README.md")).toBeTruthy();
  });

  test("a command shows what ran and what it printed", () => {
    render(
      <WorkspaceTool
        toolName="mastra_workspace_execute_command"
        input={{ command: "ls", args: ["-la"] }}
        output="total 0"
      />,
    );
    expect(screen.getByText("ls -la")).toBeTruthy();
    expect(screen.getByText(/total 0/)).toBeTruthy();
  });
});

describe("a list of steps", () => {
  test("shows each step, and nothing when there are none", () => {
    const { container, rerender } = render(<StepTrace steps={["Read the file", "Cut the clip"]} />);
    expect(screen.getByText("Read the file")).toBeTruthy();
    expect(screen.getByText("Cut the clip")).toBeTruthy();
    rerender(<StepTrace steps={[]} />);
    expect(container.textContent).toBe("");
  });
});
