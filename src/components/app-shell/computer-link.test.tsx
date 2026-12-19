import { api } from "@convex/_generated/api";
import { waitFor } from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";

import { answerQuery } from "@/test/convex";
import { renderInApp } from "@/test/render";

import { ComputerLink } from "./computer-link";

type Win = { __TAURI_INTERNALS__?: { invoke: (...args: unknown[]) => Promise<unknown> } };

function inApp(handle: (command: string, args: Record<string, unknown>) => unknown) {
  const invoke = vi.fn(async (command: unknown, args?: unknown) =>
    handle(String(command), (args ?? {}) as Record<string, unknown>),
  );
  (window as unknown as Win).__TAURI_INTERNALS__ = { invoke };
  return invoke;
}

/** Stands in for the agent server: hands out `jobs` one by one, then waits forever. */
function agentServer(jobs: { id: string; kind: string; args: Record<string, unknown> }[]) {
  const answers: unknown[] = [];
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (url === "/api/computer-link/result") {
      answers.push(JSON.parse(String(init?.body)));
      return Response.json({ ok: true });
    }
    const job = jobs.shift();
    if (job) return Response.json({ job });
    return new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () =>
        reject(new DOMException("aborted", "AbortError")),
      );
    });
  });
  vi.stubGlobal("fetch", fetchMock);
  return { fetchMock, answers };
}

afterEach(() => {
  delete (window as unknown as Win).__TAURI_INTERNALS__;
  vi.unstubAllGlobals();
});

describe("the This Computer link", () => {
  test("does nothing in a browser", async () => {
    const { fetchMock } = agentServer([]);
    renderInApp(<ComputerLink />);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(fetchMock).not.toHaveBeenCalled();
  });

  test("in the app, answers the agent's jobs with the app's own commands", async () => {
    inApp((command) => {
      if (command === "watched_folders") {
        return [
          {
            automationId: "auto1",
            automationName: "Weekly clips",
            organizationId: "team_1",
            prefix: "incoming/",
            folder: "C:\\Users\\Sam\\Videos",
          },
        ];
      }
      if (command === "open_export") throw new Error("Only files the app saved can be opened.");
      return null;
    });
    const { answers } = agentServer([
      { id: "job-1", kind: "status", args: {} },
      { id: "job-2", kind: "open_saved", args: { path: "C:\\Windows\\notepad.exe" } },
    ]);
    const { unmount } = renderInApp(<ComputerLink />);
    await waitFor(() => expect(answers).toHaveLength(2));
    expect(answers[0]).toEqual({
      id: "job-1",
      ok: true,
      result: {
        watchedFolders: [{ automationName: "Weekly clips", folder: "C:\\Users\\Sam\\Videos" }],
      },
    });
    expect(answers[1]).toMatchObject({
      id: "job-2",
      ok: false,
      error: expect.stringMatching(/Only files takewon saved/),
    });
    unmount();
  });

  test("saves a run for an editor and opens its timeline", async () => {
    answerQuery(api.automations.runs.editorFiles, {
      folder: "Weekly clips 2026-11-29",
      files: [{ name: "Weekly clips.xml", text: "<xmeml/>", editors: ["Premiere Pro"] }],
      recordings: [],
      clips: [],
      clipNames: {},
    });
    const invoke = inApp((command, args) => {
      if (command === "save_export") {
        return {
          folder: "C:\\Videos\\Takewon\\Weekly clips 2026-11-29",
          files: [
            {
              name: "Weekly clips.xml",
              path: "C:\\Videos\\Takewon\\Weekly clips 2026-11-29\\Weekly clips.xml",
            },
          ],
          failed: [],
        };
      }
      if (command === "open_export") return args.path;
      return null;
    });
    const { answers } = agentServer([
      { id: "job-3", kind: "save_for_editor", args: { runId: "run1", open: "premiere" } },
    ]);
    const { unmount } = renderInApp(<ComputerLink />);
    await waitFor(() => expect(answers).toHaveLength(1));
    expect(invoke).toHaveBeenCalledWith("open_export", {
      path: "C:\\Videos\\Takewon\\Weekly clips 2026-11-29\\Weekly clips.xml",
    });
    expect(answers[0]).toMatchObject({ ok: true, result: { opened: "Weekly clips.xml" } });
    unmount();
  });
});
