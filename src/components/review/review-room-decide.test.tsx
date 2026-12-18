import { api } from "@convex/_generated/api";
import { screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, test } from "vitest";

import { answerQuery, mutationOf, present, pushed, toastError } from "@/test/convex";

import { note, NOTES, open, REVIEW, room, setUpReviewRoom } from "./review-room.test-utils";

beforeEach(setUpReviewRoom);

describe("deciding a review", () => {
  test("Approve and Ask for changes send the decision", async () => {
    const { user } = open(
      room({ clips: room().clips.map((each: Record<string, unknown>) => ({ ...each, open: 0 })) }),
    );
    await user.click(screen.getByRole("button", { name: "Approve" }));
    expect(mutationOf(api.review.reviews.decide)).toHaveBeenLastCalledWith({
      reviewId: REVIEW,
      approved: true,
    });
    await user.click(screen.getByRole("button", { name: "Ask for changes" }));
    expect(mutationOf(api.review.reviews.decide)).toHaveBeenLastCalledWith({
      reviewId: REVIEW,
      approved: false,
    });
  });

  test("approving with comments still open asks first", async () => {
    const { user } = open();
    await user.click(screen.getByRole("button", { name: "Approve" }));
    const ask = await screen.findByRole("alertdialog", {
      name: "Approve with 2 comments still open?",
    });
    expect(mutationOf(api.review.reviews.decide)).not.toHaveBeenCalled();
    await user.click(within(ask).getByRole("button", { name: "Keep reviewing" }));
    expect(mutationOf(api.review.reviews.decide)).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Approve" }));
    await user.click(await screen.findByRole("button", { name: "Approve anyway" }));
    expect(mutationOf(api.review.reviews.decide)).toHaveBeenLastCalledWith({
      reviewId: REVIEW,
      approved: true,
    });
  });

  test("a review approved with comments open says how many are open", () => {
    open(room({ status: "approved", decidedBy: "u2" }));
    expect(screen.getByText("Approved by Maya Ortiz · 2 open")).toBeInTheDocument();
  });

  test("says when an automation is waiting on the decision", () => {
    open(room({ holdsRun: true, fromRun: true }));
    expect(screen.getByText(/An automation is paused on this review/)).toBeInTheDocument();
  });

  test("a decided review shows who decided, and can be put back", async () => {
    const { user } = open(
      room({
        status: "approved",
        decidedBy: "u2",
        clips: room().clips.map((each: Record<string, unknown>) => ({ ...each, open: 0 })),
      }),
    );
    expect(screen.getByText("Approved by Maya Ortiz")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Approve" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "More" }));
    await user.click(await screen.findByRole("menuitem", { name: "Put back in review" }));
    expect(mutationOf(api.review.reviews.reopen)).toHaveBeenCalledWith({ reviewId: REVIEW });
  });

  test("an open review has nothing to put back", async () => {
    const { user } = open();
    await user.click(screen.getByRole("button", { name: "More" }));
    expect(await screen.findByRole("menuitem", { name: "Delete review" })).toBeInTheDocument();
    expect(screen.queryByRole("menuitem", { name: "Put back in review" })).not.toBeInTheDocument();
  });

  test("deleting goes back to the list, and a refusal is shown", async () => {
    const { user } = open();
    await user.click(screen.getByRole("button", { name: "More" }));
    await user.click(await screen.findByRole("menuitem", { name: "Delete review" }));
    await waitFor(() =>
      expect(pushed).toHaveBeenCalledWith("/review", { transitionTypes: ["nav-back"] }),
    );
    expect(mutationOf(api.review.reviews.remove)).toHaveBeenCalledWith({ reviewId: REVIEW });

    pushed.mockClear();
    mutationOf(api.review.reviews.remove).mockRejectedValueOnce({
      data: { message: "An automation is waiting on this review." },
    });
    await user.click(screen.getByRole("button", { name: "More" }));
    await user.click(await screen.findByRole("menuitem", { name: "Delete review" }));
    await waitFor(() =>
      expect(toastError).toHaveBeenCalledWith("An automation is waiting on this review."),
    );
    expect(pushed).not.toHaveBeenCalled();
  });
});

describe("who is here and new versions", () => {
  test("shows the teammates in the room right now", () => {
    present.push(
      { userId: "u2", online: true, lastDisconnected: 0 },
      { userId: "u3", online: false, lastDisconnected: 5 },
    );
    open();
    const here = screen.getByRole("list", { name: "Here now" });
    expect(within(here).getAllByRole("listitem")).toHaveLength(2);
    expect(within(here).getByText("Maya Ortiz")).toBeInTheDocument();
    expect(within(here).queryByText("Dev Patel")).not.toBeInTheDocument();
    expect(screen.getByText("2 here now")).toBeInTheDocument();
  });

  test("shows a client in the room, marked as one, and who is typing where", async () => {
    NOTES.clip_a = [note({ id: "t1", body: "Logo?", authorId: "guest:riley", client: true })];
    present.push(
      {
        userId: "guest:riley",
        online: true,
        lastDisconnected: 0,
        data: {
          name: "Riley Client",
          client: true,
          typing: { clipId: "clip_a", version: 1, threadId: "t1" },
        },
      },
      {
        userId: "u2",
        online: true,
        lastDisconnected: 0,
        data: { typing: { clipId: "clip_a", version: 1, threadId: null } },
      },
      {
        // Typing on another clip shows nowhere here.
        userId: "u3",
        online: true,
        lastDisconnected: 0,
        data: { typing: { clipId: "clip_b", version: 2, threadId: null } },
      },
    );
    const { user } = open();
    const here = screen.getByRole("list", { name: "Here now" });
    expect(within(here).getByText("Riley Client")).toBeInTheDocument();
    expect(screen.getByText("4 here now")).toBeInTheDocument();
    const comments = screen.getByRole("region", { name: "Comments" });
    const statuses = within(comments)
      .getAllByRole("status")
      .map((line) => line.textContent);
    expect(statuses).toEqual(["Riley is typing…", "Maya is typing…"]);
    await user.hover(within(here).getByText("Riley Client").closest("span")!);
    expect((await screen.findAllByText("Riley Client (client)")).length).toBeGreaterThan(0);
    NOTES.clip_a = [];
  });

  test("tells the room when you type, and when you stop", async () => {
    const { user } = open();
    const box = screen.getByRole("textbox", { name: /^Comment at this moment/ });
    await user.type(box, "Hi");
    const said = mutationOf(api.team.presence.typing);
    expect(said).toHaveBeenCalledTimes(1);
    expect(said).toHaveBeenCalledWith({
      roomId: REVIEW,
      typing: { clipId: "clip_a", version: 1, threadId: null },
    });
    await user.click(document.body);
    expect(said).toHaveBeenLastCalledWith({ roomId: REVIEW, typing: null });
  });

  test("says when you are alone", () => {
    open();
    expect(screen.getByText("Only you here")).toBeInTheDocument();
  });

  test("New version offers each recent file once, without the ones already used", async () => {
    answerQuery(api.automations.jobs.outputs, [
      {
        jobId: "j2",
        stepId: "video-trim",
        finishedAt: 1_700_000_100_000,
        urls: ["https://files.example/a-tight.mp4", "https://files.example/a.mp4"],
      },
      {
        jobId: "j1",
        stepId: "video-trim",
        finishedAt: 1_700_000_000_000,
        urls: ["https://files.example/a-tight.mp4"],
      },
    ]);
    const { user } = open();
    await user.click(screen.getByRole("button", { name: "New version" }));
    const dialog = await screen.findByRole("dialog", { name: "Add a new version" });
    const files = within(dialog).getAllByRole("button", { name: /\.mp4/ });
    expect(files).toHaveLength(1);
    await user.click(files[0]);
    expect(mutationOf(api.review.reviews.addVersion)).toHaveBeenCalledWith({
      clipId: "clip_a",
      url: "https://files.example/a-tight.mp4",
    });
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  test("New version lists files by their readable names", async () => {
    const made = "https://files.example/ca4934e3-5b1f-4c3e-9a77-0d2f1b6e8a10_output_0.mp4";
    answerQuery(api.automations.jobs.outputs, [
      {
        jobId: "j3",
        stepId: "video-split",
        finishedAt: 1_700_000_100_000,
        urls: [made],
        names: { [made]: "Space interviews clip 1" },
      },
    ]);
    const { user } = open();
    await user.click(screen.getByRole("button", { name: "New version" }));
    const dialog = await screen.findByRole("dialog", { name: "Add a new version" });
    expect(within(dialog).getByRole("button", { name: /Space interviews clip 1/ })).toBeTruthy();
    expect(dialog.textContent).not.toContain("ca4934e3");
  });

  test("New version names each file's step as the automation does, and offers only videos", async () => {
    const clip = "https://files.example/0b1c2d3e_output_0.mp4";
    const edit = "https://files.example/9f8e7d6c_output_0.mp4";
    answerQuery(api.automations.jobs.outputs, [
      {
        jobId: "j5",
        stepId: "ffmpeg-compose",
        stepName: "Caption TikTok clips",
        finishedAt: 1_700_000_300_000,
        urls: [clip],
        names: { [clip]: "Crew interview clip" },
      },
      {
        jobId: "j4",
        stepId: "generate-ass",
        stepName: null,
        finishedAt: 1_700_000_200_000,
        urls: ["https://files.example/0b1c2d3e_captions.ass"],
        names: {},
      },
      {
        jobId: "j6",
        stepId: "video-thumbnail",
        stepName: "Cover image",
        finishedAt: 1_700_000_100_000,
        urls: ["https://files.example/cover.png"],
      },
      {
        jobId: "j7",
        stepId: "ffmpeg-compose",
        stepName: null,
        finishedAt: 1_700_000_000_000,
        urls: [edit],
        names: { [edit]: "Custom edit 1" },
      },
    ]);
    const { user } = open();
    await user.click(screen.getByRole("button", { name: "New version" }));
    const dialog = await screen.findByRole("dialog", { name: "Add a new version" });
    const files = within(dialog).getAllByRole("button");
    const picks = files.filter((button) => /clip|edit/i.test(button.textContent ?? ""));
    expect(picks.map((button) => button.textContent)).toEqual([
      expect.stringMatching(/^Crew interview clipCaption TikTok clips · /),
      expect.stringMatching(/^Custom edit 1Custom edit · /),
    ]);
    expect(dialog.textContent).not.toMatch(/ffmpeg|caption file|\.ass|cover/i);
  });

  test("New version says so when there is nothing to pick", async () => {
    answerQuery(api.automations.jobs.outputs, []);
    const { user } = open();
    await user.click(screen.getByRole("button", { name: "New version" }));
    expect(await screen.findByText(/No other files yet/)).toBeInTheDocument();
  });
});
