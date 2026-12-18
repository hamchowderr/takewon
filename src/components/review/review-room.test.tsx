import { api } from "@convex/_generated/api";
import { act, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, test } from "vitest";

import { mutationOf, toastError, toastPlain } from "@/test/convex";

import { missingTourTargets } from "@/test/tours";
import { REVIEW_TOUR } from "./review-tour";
import {
  note,
  NOTES,
  open,
  room,
  setUpReviewRoom,
  type UndoToast,
  video,
} from "./review-room.test-utils";

beforeEach(setUpReviewRoom);

describe("the review room", () => {
  test("shows a way back when the review is gone", () => {
    open(null);
    expect(screen.getByText(/This review is gone/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to Review" })).toHaveAttribute("href", "/review");
  });

  test("opens on the first clip, at its newest version", () => {
    const { container } = open();
    expect(screen.getByRole("heading", { name: "Weekly clips" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: /Clip 1 of 2.*Opening hello/ })).toBeInTheDocument();
    expect(video(container)).toHaveAttribute("src", "https://files.example/a.mp4");
    // One version: nothing to switch between.
    expect(screen.queryByRole("group", { name: "Version" })).not.toBeInTheDocument();
  });

  test("a link to a comment opens its clip, at its version and moment, with its thread marked", async () => {
    const reply = note({ id: "r1", parentId: "n1", version: 1, time: 2, body: "A reply" });
    NOTES.clip_b.push(reply);
    const { container } = open(room(), { clip: "clip_b", comment: "r1" });
    expect(screen.getByRole("heading", { name: /Clip 2 of 2/ })).toBeInTheDocument();
    await waitFor(() =>
      expect(video(container)).toHaveAttribute("src", "https://files.example/b.mp4"),
    );
    expect(screen.getByRole("button", { name: "Version 1" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await waitFor(() => expect(video(container).currentTime).toBe(2));
    expect(container.querySelector("#thread-n1")).toHaveClass("ring-2");
    expect(Element.prototype.scrollIntoView).toHaveBeenCalled();
    NOTES.clip_b.pop();
  });

  test("a clip with two versions can be compared side by side, then back to one", async () => {
    const { container, user } = open(room(), { clip: "clip_b" });
    // One version only: nothing to compare.
    await user.click(screen.getByRole("button", { name: /Opening hello/ }));
    expect(screen.queryByRole("button", { name: "Compare" })).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /Why the station matters/ }));
    await user.click(screen.getByRole("button", { name: "Compare" }));
    const compare = screen.getByRole("region", { name: "Compare versions" });
    expect(compare.querySelector("[data-compare-side=left] video")!.getAttribute("src")).toBe(
      "https://files.example/b.mp4",
    );
    expect(compare.querySelector("[data-compare-side=right] video")!.getAttribute("src")).toBe(
      "https://files.example/b-v2.mp4",
    );

    await user.selectOptions(
      within(compare).getByRole("combobox", { name: "Version on the right" }),
      "1",
    );
    await user.click(within(compare).getByRole("button", { name: "Done comparing" }));
    expect(screen.queryByRole("region", { name: "Compare versions" })).not.toBeInTheDocument();
    expect(video(container)).toHaveAttribute("src", "https://files.example/b.mp4");
  });

  test("shows what the client said, and marks a client's comment", () => {
    NOTES.clip_a = [note({ id: "c", body: "Bigger logo", authorId: "guest:x", client: true })];
    const { container } = open(room({ clientVerdict: { name: "Riley", approved: false, at: 1 } }));
    expect(container.querySelector("[data-client-verdict=changes]")).toHaveTextContent(
      "Riley wants changes",
    );
    expect(screen.getByText("Client")).toBeVisible();
    expect(screen.getByRole("button", { name: "Share" })).toBeVisible();
    NOTES.clip_a = [];
  });

  test("a link to a comment that is gone still opens the room", () => {
    const { container } = open(room(), { clip: "clip_b", comment: "gone" });
    expect(screen.getByRole("heading", { name: /Clip 2 of 2/ })).toBeInTheDocument();
    expect(video(container)).toHaveAttribute("src", "https://files.example/b-v2.mp4");
  });

  test("the clip list shows what is open on each and switches the clip", async () => {
    const { container, user } = open();
    const list = screen.getByRole("navigation", { name: "Clips in this review" });
    expect(within(list).getByText("No comments")).toBeInTheDocument();
    expect(within(list).getByText("2 to resolve")).toBeInTheDocument();

    await user.click(within(list).getByRole("button", { name: /Why the station matters/ }));
    expect(screen.getByRole("heading", { name: /Clip 2 of 2/ })).toBeInTheDocument();
    expect(video(container)).toHaveAttribute("src", "https://files.example/b-v2.mp4");
    expect(screen.getByText("On version two")).toBeInTheDocument();
    expect(screen.queryByText("On version one")).not.toBeInTheDocument();
  });

  test("the clip list shows a numbered picture of each clip's newest version", () => {
    open();
    const list = screen.getByRole("navigation", { name: "Clips in this review" });
    const previews = list.querySelectorAll("[data-clip-preview]");
    expect(previews).toHaveLength(2);
    expect(previews[1].querySelector("video")).toHaveAttribute(
      "src",
      "https://files.example/b-v2.mp4#t=0.1",
    );
    expect(Array.from(previews).map((preview) => preview.textContent)).toEqual(["1", "2"]);
  });

  test("the clip and its comments share one row, which sizes the clip to its shape", () => {
    open();
    const stage = screen.getByRole("region", { name: "Clip" });
    const comments = screen.getByRole("region", { name: "Comments" });
    expect(stage.parentElement).toBe(comments.parentElement);
    expect(stage.parentElement).toHaveClass("stage-row");
    expect(stage).toHaveAttribute("data-stage");
  });

  test("switching version changes the file and shows that version's comments", async () => {
    const { container, user } = open();
    await user.click(screen.getByRole("button", { name: /Why the station matters/ }));
    const versions = screen.getByRole("group", { name: "Version" });
    expect(within(versions).getByRole("button", { name: "Version 2" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await user.click(within(versions).getByRole("button", { name: "Version 1" }));
    expect(video(container)).toHaveAttribute("src", "https://files.example/b.mp4");
    expect(screen.getByText("On version one")).toBeInTheDocument();
    expect(screen.queryByText("On version two")).not.toBeInTheDocument();
  });

  test("a new comment is saved on the clip and version on screen, at the clip's moment", async () => {
    const { container, user } = open();
    await user.click(screen.getByRole("button", { name: /Why the station matters/ }));
    await user.click(screen.getByRole("button", { name: "Version 1" }));
    Object.defineProperty(video(container), "currentTime", { value: 3.5, writable: true });
    await user.type(
      screen.getByRole("textbox", { name: /^Comment at this moment/ }),
      "Trim this{Enter}",
    );
    expect(mutationOf(api.review.reviews.comment)).toHaveBeenCalledWith({
      clipId: "clip_b",
      body: "Trim this",
      time: 3.5,
      version: 1,
      parentId: undefined,
    });
  });

  test("writing a comment pauses the clip", async () => {
    const { container, user } = open();
    await user.click(screen.getByRole("button", { name: "Play" }));
    expect(video(container).paused).toBe(false);
    await user.click(screen.getByRole("textbox", { name: /^Comment at this moment/ }));
    expect(video(container).paused).toBe(true);
  });

  test("a reply, a resolve and a delete reach the backend", async () => {
    NOTES.clip_a = [note({ id: "mine", time: 4, body: "My note", authorId: "u1", mine: true })];
    const { user } = open();
    await user.click(screen.getByRole("button", { name: "Reply" }));
    await user.type(screen.getByRole("textbox", { name: "Reply" }), "More{Enter}");
    expect(mutationOf(api.review.reviews.comment)).toHaveBeenCalledWith(
      expect.objectContaining({ clipId: "clip_a", body: "More", parentId: "mine" }),
    );
    await user.click(screen.getByRole("button", { name: "Resolve" }));
    expect(mutationOf(api.review.reviews.resolve)).toHaveBeenCalledWith({
      commentId: "mine",
      resolved: true,
    });
    await user.click(screen.getByRole("button", { name: "Delete your comment" }));
    // The comment goes at once, and the delete waits until the Undo is over.
    expect(screen.queryByText("My note")).toBeNull();
    expect(mutationOf(api.review.reviews.removeComment)).not.toHaveBeenCalled();
    const [, options] = toastPlain.mock.lastCall as [string, UndoToast];
    act(() => options.onAutoClose());
    expect(mutationOf(api.review.reviews.removeComment)).toHaveBeenCalledWith({
      commentId: "mine",
    });
    NOTES.clip_a = [];
  });

  test("a deleted comment can be brought back with Undo", async () => {
    NOTES.clip_a = [note({ id: "mine", time: 4, body: "My note", authorId: "u1", mine: true })];
    const { user, unmount } = open();
    await user.click(screen.getByRole("button", { name: "Delete your comment" }));
    const [message, options] = toastPlain.mock.lastCall as [string, UndoToast];
    expect(message).toBe("Comment deleted");
    expect(options.duration).toBe(6000);
    expect(options.action.label).toBe("Undo");
    act(() => options.action.onClick());
    expect(screen.getByText("My note")).toBeVisible();
    // Undone, so neither the toast closing nor leaving the room deletes it.
    act(() => options.onDismiss());
    unmount();
    expect(mutationOf(api.review.reviews.removeComment)).not.toHaveBeenCalled();
    NOTES.clip_a = [];
  });

  test("leaving the room while the Undo shows still deletes the comment", async () => {
    NOTES.clip_a = [note({ id: "mine", time: 4, body: "My note", authorId: "u1", mine: true })];
    const { user, unmount } = open();
    await user.click(screen.getByRole("button", { name: "Delete your comment" }));
    unmount();
    expect(mutationOf(api.review.reviews.removeComment)).toHaveBeenCalledTimes(1);
    NOTES.clip_a = [];
  });

  test("the agent can be tagged from the comment box, and asked again when no answer came", async () => {
    NOTES.clip_a = [
      note({ id: "q", time: 2, body: "@Agent is it sharp?", authorId: "u1", mine: true }),
      note({
        id: "a",
        parentId: "q",
        time: 2,
        authorId: "agent",
        authorName: "Agent",
        body: "The agent could not be reached. Ask again in a moment.",
        agent: { askedBy: "u1", state: "failed" },
        mine: true,
      }),
    ];
    const { user } = open();
    const box = screen.getByRole("textbox", { name: /^Comment at this moment/ });
    await user.type(box, "@ag");
    await user.click(screen.getByRole("option", { name: /Agent/ }));
    await user.type(box, "what do you think?{Enter}");
    expect(mutationOf(api.review.reviews.comment)).toHaveBeenCalledWith(
      expect.objectContaining({ clipId: "clip_a", body: "@Agent what do you think?" }),
    );
    await user.click(screen.getByRole("button", { name: "Ask again" }));
    expect(mutationOf(api.review.reviews.askAgentAgain)).toHaveBeenCalledWith({ commentId: "a" });
    NOTES.clip_a = [];
  });

  test("pressing a face on the timeline jumps to that comment", async () => {
    const { container, user } = open();
    await user.click(screen.getByRole("button", { name: /Why the station matters/ }));
    const player = video(container);
    Object.defineProperty(player, "duration", { value: 6, configurable: true });
    Object.defineProperty(player, "currentTime", { value: 0, writable: true });
    player.dispatchEvent(new Event("loadedmetadata"));
    await user.click(await screen.findByRole("button", { name: "Maya Ortiz's comment at 0:01" }));
    expect(player.currentTime).toBe(1);
    expect(screen.getByText("0:01 / 0:06")).toBeInTheDocument();
  });

  test("a failed save tells the person and keeps their text", async () => {
    mutationOf(api.review.reviews.comment).mockRejectedValueOnce({
      data: { message: "Too many." },
    });
    const { user } = open();
    const box = screen.getByRole("textbox", { name: /^Comment at this moment/ });
    await user.type(box, "Keep{Enter}");
    await waitFor(() => expect(toastError).toHaveBeenCalledWith("Too many."));
    expect(box).toHaveValue("Keep");
  });
});

describe("the tour of the review room", () => {
  test("has a place on the page for every part it points at", () => {
    open();
    expect(missingTourTargets(REVIEW_TOUR)).toEqual([]);
  });
});
