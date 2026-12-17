import { createRef, type SetStateAction } from "react";
import { beforeEach, describe, expect, test, vi } from "vitest";

import { chooseFilesOnDesktop } from "@/lib/desktop";

import {
  pageSendables,
  pickSendables,
  type Sendable,
  sendEach,
  type SendSteps,
  type StartedUpload,
  StoppedUpload,
  withoutUpload,
} from "./send-file";

vi.mock("@/lib/desktop", async (actual) => ({
  ...(await actual<typeof import("@/lib/desktop")>()),
  chooseFilesOnDesktop: vi.fn(),
}));

const started = {
  uploadId: "u1",
  uploadUrl: "https://put",
  parts: null,
} as unknown as StartedUpload;

describe("files ready to send", () => {
  beforeEach(() => vi.mocked(chooseFilesOnDesktop).mockReset());

  test("a file from the page goes through the browser", async () => {
    const sendFile = vi.fn().mockResolvedValue(undefined);
    const file = new File(["abc"], "clip.mp4", { type: "video/mp4" });
    const [sendable] = pageSendables([file], sendFile);
    expect(sendable).toMatchObject({ name: "clip.mp4", type: "video/mp4", size: 3 });
    const onProgress = vi.fn();
    await sendable.go(started, onProgress);
    expect(sendFile).toHaveBeenCalledWith(started, file, onProgress);
  });

  test("in the desktop app, picked files are sent from disk", async () => {
    const disk = { path: "/v/clip.mov", name: "clip.mov", size: 9, contentType: "video/quicktime" };
    vi.mocked(chooseFilesOnDesktop).mockResolvedValue([disk]);
    const fromDisk = { send: vi.fn().mockResolvedValue(undefined), carryOn: vi.fn() };
    const files = await pickSendables(true, createRef<HTMLInputElement>(), fromDisk);
    expect(files).toHaveLength(1);
    expect(files?.[0]).toMatchObject({ name: "clip.mov", type: "video/quicktime", size: 9 });
    const onProgress = vi.fn();
    await files?.[0].go(started, onProgress);
    expect(fromDisk.send).toHaveBeenCalledWith(started, disk, onProgress);
  });

  test("outside the app, the page's file input opens instead", async () => {
    const input = { current: { click: vi.fn() } as unknown as HTMLInputElement };
    const files = await pickSendables(false, input, { send: vi.fn(), carryOn: vi.fn() });
    expect(files).toBeNull();
    expect(input.current.click).toHaveBeenCalled();
    expect(chooseFilesOnDesktop).not.toHaveBeenCalled();
  });

  test("a finished upload leaves the progress list", () => {
    expect(withoutUpload({ a: 1, b: 2 }, "a")).toEqual({ b: 2 });
  });
});

describe("sending files one at a time", () => {
  function steps() {
    let inFlight: Record<string, { name: string; percent: number }> = {};
    const seen: (typeof inFlight)[] = [];
    return {
      seen,
      inFlight: () => inFlight,
      steps: {
        start: vi.fn(async (file: { name: string }) => ({
          uploadId: `id-${file.name}`,
          uploadUrl: "https://put",
          parts: null,
        })) as unknown as SendSteps["start"],
        finish: vi.fn().mockResolvedValue(null),
        remove: vi.fn().mockResolvedValue(null),
        setInFlight: (next: SetStateAction<typeof inFlight>) => {
          inFlight = typeof next === "function" ? next(inFlight) : next;
          seen.push(inFlight);
        },
        onSent: vi.fn(),
        onStopped: vi.fn(),
      },
    };
  }
  const sendable = (name: string, go: Sendable["go"]): Sendable => ({
    name,
    type: "video/mp4",
    size: 1,
    go,
  });

  test("shows progress, finishes each file, then clears it", async () => {
    const s = steps();
    await sendEach([sendable("a.mp4", async (_started, onProgress) => onProgress(50))], s.steps);
    expect(s.seen.some((row) => row["id-a.mp4"]?.percent === 50)).toBe(true);
    expect(s.steps.finish).toHaveBeenCalledWith("id-a.mp4");
    expect(s.steps.onSent).toHaveBeenCalledTimes(1);
    expect(s.inFlight()).toEqual({});
  });

  test("a failed file is removed and the next one still goes", async () => {
    const s = steps();
    await sendEach(
      [
        sendable("bad.mp4", async () => {
          throw new Error("CORS");
        }),
        sendable("good.mp4", async () => undefined),
      ],
      s.steps,
    );
    expect(s.steps.remove).toHaveBeenCalledWith("id-bad.mp4");
    expect(s.steps.finish).toHaveBeenCalledWith("id-good.mp4");
    expect(s.inFlight()).toEqual({});
  });

  test("a failed file is handed back with the reason, to send again", async () => {
    const s = steps();
    const onFailed = vi.fn();
    const bad = sendable("bad.mp4", async () => {
      throw new Error("CORS");
    });
    await sendEach([bad], { ...s.steps, onFailed });
    expect(onFailed).toHaveBeenCalledTimes(1);
    const [failed] = onFailed.mock.calls[0];
    expect(failed.file).toBe(bad);
    expect(failed.reason).toMatch(/CORS rule allows PUT/);
    expect(s.steps.remove).toHaveBeenCalledWith("id-bad.mp4");
  });

  test("the backend's own reason is shown when it gives one", async () => {
    const s = steps();
    const onFailed = vi.fn();
    await sendEach(
      [
        sendable("big.mp4", async () => {
          throw Object.assign(new Error("x"), { data: { message: "Files can be up to 4.9 TB." } });
        }),
      ],
      { ...s.steps, onFailed },
    );
    expect(onFailed.mock.calls[0][0].reason).toBe("Files can be up to 4.9 TB.");
  });

  test("in the desktop app, a failed file is written to its log file", async () => {
    const invoke = vi.fn().mockResolvedValue(null);
    (window as unknown as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__ = { invoke };
    try {
      const s = steps();
      await sendEach(
        [
          sendable("bad.mp4", async () => {
            throw new Error("Network error");
          }),
        ],
        { ...s.steps, onFailed: vi.fn() },
      );
      expect(invoke).toHaveBeenCalledWith("write_log", {
        level: "error",
        message: "upload id-bad.mp4 failed: bad.mp4 (1 bytes): Network error",
      });
    } finally {
      delete (window as unknown as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
    }
  });

  test("a file stopped part way is kept, not removed", async () => {
    const s = steps();
    await sendEach(
      [
        sendable("big.mov", async () => {
          throw new StoppedUpload("stopped");
        }),
      ],
      s.steps,
    );
    expect(s.steps.onStopped).toHaveBeenCalledWith("big.mov");
    expect(s.steps.remove).not.toHaveBeenCalled();
  });
});
