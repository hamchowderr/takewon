import { api } from "@convex/_generated/api";
import { renderHook, screen, waitFor } from "@testing-library/react";
import type { FileUIPart } from "ai";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, test, vi } from "vitest";

import { TeamContext } from "@/lib/team-context";
import { actionOf, mutationOf } from "@/test/convex";
import { renderInApp, TEAM } from "@/test/render";

import { ChatFile, chatFileProblem, useStoreChatFiles } from "./chat-files";

/**
 * Files attached in the agent chat go to the team's bucket as uploads; the turn carries
 * only links (takewon-file:<upload id>), and the chat shows them from a fresh link.
 */

const sent: File[] = [];
vi.mock("@/lib/upload", () => ({
  putWithProgress: async (_url: string, file: File) => {
    sent.push(file);
  },
}));
const toastError = vi.fn();
vi.mock("sonner", () => ({ toast: { error: (text: string) => toastError(text) } }));

const inTeam = ({ children }: { children: ReactNode }) => (
  <TeamContext.Provider value={TEAM}>{children}</TeamContext.Provider>
);

const PNG: FileUIPart = {
  type: "file",
  url: "data:image/png;base64,iVBORw0KGgo=",
  mediaType: "image/png",
  filename: "board.png",
};

beforeEach(() => {
  sent.length = 0;
  toastError.mockClear();
  actionOf(api.library.storage.startUpload).mockResolvedValue({
    uploadId: "k57upload1",
    uploadUrl: "https://r2.example/put",
    parts: null,
  });
  mutationOf(api.library.storage.finishUpload).mockResolvedValue(null);
  mutationOf(api.library.storage.removeUpload).mockResolvedValue(null);
});

describe("chat attachments", () => {
  test("go to the bucket as chat uploads, and the turn carries links only", async () => {
    const { result } = renderHook(() => useStoreChatFiles(), { wrapper: inTeam });
    const stored = await result.current([PNG]);
    expect(actionOf(api.library.storage.startUpload)).toHaveBeenCalledWith({
      organizationId: TEAM.id,
      fileName: "board.png",
      contentType: "image/png",
      // The size of the file sent (jsdom reads a data URL its own way).
      size: sent[0]?.size,
      purpose: "chat",
    });
    expect(sent[0]?.name).toBe("board.png");
    expect(mutationOf(api.library.storage.finishUpload)).toHaveBeenCalledWith({
      uploadId: "k57upload1",
    });
    expect(stored).toEqual([{ ...PNG, url: "takewon-file:k57upload1" }]);
    expect(JSON.stringify(stored)).not.toContain("base64");
  });

  test("a failed upload is removed and keeps the message in the box", async () => {
    actionOf(api.library.storage.startUpload).mockResolvedValue({
      uploadId: "k57upload2",
      uploadUrl: null,
      parts: null,
    });
    mutationOf(api.library.storage.finishUpload).mockRejectedValue(new Error("bucket said no"));
    const { result } = renderHook(() => useStoreChatFiles(), { wrapper: inTeam });
    expect(await result.current([PNG])).toBeNull();
    expect(mutationOf(api.library.storage.removeUpload)).toHaveBeenCalledWith({
      uploadId: "k57upload2",
    });
    expect(toastError).toHaveBeenCalled();
  });

  test("pictures, PDFs and text files stay within what the model reads; videos may be big", () => {
    const mb = 1024 * 1024;
    expect(chatFileProblem({ name: "a.png", type: "image/png", size: 6 * mb })).toMatch(/5 MB/);
    expect(chatFileProblem({ name: "a.pdf", type: "application/pdf", size: 4 * mb })).toBeNull();
    expect(chatFileProblem({ name: "ep.mp4", type: "video/mp4", size: 150 * mb })).toBeNull();
  });

  test("a file in a chat shows from a fresh link to its upload", async () => {
    actionOf(api.library.storage.linkFor).mockResolvedValue("https://r2.example/get/board.png");
    renderInApp(
      <ChatFile link="takewon-file:k57upload1" mediaType="image/png" filename="board.png" />,
    );
    await waitFor(() =>
      expect(screen.getByRole("img")).toHaveAttribute("src", "https://r2.example/get/board.png"),
    );
    expect(actionOf(api.library.storage.linkFor)).toHaveBeenCalledWith({ uploadId: "k57upload1" });
  });

  test("a video plays in the chat", async () => {
    actionOf(api.library.storage.linkFor).mockResolvedValue("https://r2.example/get/ep.mp4");
    renderInApp(
      <ChatFile link="takewon-file:k57upload3" mediaType="video/mp4" filename="ep.mp4" />,
    );
    const video = await screen.findByLabelText("ep.mp4");
    expect(video).toHaveAttribute("src", "https://r2.example/get/ep.mp4");
  });
});
