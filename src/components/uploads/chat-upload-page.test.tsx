import { api } from "@convex/_generated/api";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, test, vi } from "vitest";

import { actionOf, answerQuery, mutationOf } from "@/test/convex";

import { ChatUploadPage } from "./chat-upload-page";

// Sending the bytes is the shared upload helper's job, tested on its own; here it reports
// progress and finishes.
const sendStartedUpload = vi.hoisted(() =>
  vi.fn(async (_started: unknown, _file: File, onProgress: (percent: number) => void) => {
    onProgress(50);
    onProgress(100);
  }),
);
vi.mock("@/lib/send-file", () => ({ sendStartedUpload }));

const TOKEN = "b".repeat(48);

function open(over: Record<string, unknown> = {}) {
  return {
    state: "open",
    teamName: "Salt House",
    personName: "Sam",
    app: "telegram",
    expiresAt: Date.now() + 42 * 60_000,
    files: [],
    ...over,
  };
}

beforeEach(() => {
  sendStartedUpload.mockClear();
});

describe("the upload page the agent sends in a chat app", () => {
  test("says which team the files go to and how long the link works", () => {
    answerQuery(api.review.chatUploads.about, open());
    render(<ChatUploadPage token={TOKEN} />);
    expect(screen.getByRole("heading", { name: "Send files to Salt House" })).toBeTruthy();
    expect(screen.getByText(/as Sam's uploads/)).toBeTruthy();
    expect(screen.getByText(/the agent in Telegram can work on them/)).toBeTruthy();
    expect(screen.getByText(/works for 42 more minutes/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Choose files" })).toBeTruthy();
  });

  test("a link that has run out says to ask for a new one", () => {
    answerQuery(api.review.chatUploads.about, { state: "expired" });
    render(<ChatUploadPage token={TOKEN} />);
    expect(screen.getByRole("heading", { name: "This link has run out" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Choose files" })).toBeNull();
  });

  test("a chosen file goes straight to storage and is finished with the link's key", async () => {
    answerQuery(api.review.chatUploads.about, open());
    actionOf(api.review.chatUploads.start).mockResolvedValue({
      uploadId: "u1",
      uploadUrl: "https://bucket.example/put",
      parts: null,
    });
    const finish = mutationOf(api.review.chatUploads.finish);
    render(<ChatUploadPage token={TOKEN} />);

    const file = new File(["video"], "Episode 12.mp4", { type: "video/mp4" });
    fireEvent.change(screen.getByLabelText("Files to send"), { target: { files: [file] } });

    await waitFor(() => expect(finish).toHaveBeenCalledWith({ token: TOKEN, uploadId: "u1" }));
    expect(actionOf(api.review.chatUploads.start)).toHaveBeenCalledWith({
      token: TOKEN,
      fileName: "Episode 12.mp4",
      contentType: "video/mp4",
      size: 5,
    });
    expect(sendStartedUpload).toHaveBeenCalledOnce();
    expect(await screen.findByText("Sent")).toBeTruthy();
  });

  test("a file that fails says so and gives up its half-made upload", async () => {
    answerQuery(api.review.chatUploads.about, open());
    actionOf(api.review.chatUploads.start).mockResolvedValue({
      uploadId: "u2",
      uploadUrl: "https://bucket.example/put",
      parts: null,
    });
    sendStartedUpload.mockRejectedValueOnce(new Error("The connection dropped."));
    const cancel = actionOf(api.review.chatUploads.cancel).mockResolvedValue(null);
    render(<ChatUploadPage token={TOKEN} />);

    const file = new File(["video"], "Take 2.mov", { type: "video/quicktime" });
    fireEvent.change(screen.getByLabelText("Files to send"), { target: { files: [file] } });

    expect(await screen.findByText("Not sent")).toBeTruthy();
    expect(screen.getByText("Take 2.mov did not upload.")).toBeTruthy();
    expect(cancel).toHaveBeenCalledWith({ token: TOKEN, uploadId: "u2" });
    expect(mutationOf(api.review.chatUploads.finish)).not.toHaveBeenCalled();
  });

  test("files sent earlier on the same link show their Library name", () => {
    answerQuery(
      api.review.chatUploads.about,
      open({
        files: [{ uploadId: "u0", fileName: "Intro.mp4", size: 10, ready: true, shortId: "V12" }],
      }),
    );
    render(<ChatUploadPage token={TOKEN} />);
    expect(screen.getByText("Intro.mp4")).toBeTruthy();
    expect(screen.getByText("In the Library as V12")).toBeTruthy();
  });
});
