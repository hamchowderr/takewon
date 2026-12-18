import { api } from "@convex/_generated/api";
import { type LookProposal, proposalFromExamples } from "@takewon/automation-core";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, test } from "vitest";

import { actionOf, answerQuery, mutationOf } from "@/test/convex";
import { renderInApp, TEAM } from "@/test/render";

import { StyleSetupView } from "./style-setup-view";

const video = (id: string, fileName: string) => ({
  _id: id,
  fileName,
  status: "ready",
  contentType: "video/mp4",
});

const LOOK = {
  frame: { shape: "vertical", fill: "crop", brightness: 0, contrast: 1, saturation: 1, warmth: 0 },
  captions: { style: "word_by_word", word_color: "#0F9D58", line_color: "#FFFFFF" },
  shotSeconds: 2,
  notes: "",
} as LookProposal;

function page(uploads: unknown[]) {
  answerQuery(api.team.teamSettings.get, { canEdit: true, brand: {}, music: [] });
  answerQuery(api.library.storage.listUploads, uploads);
  actionOf(api.library.storage.previewLinks).mockResolvedValue([]);
  renderInApp(<StyleSetupView />);
  return userEvent.setup();
}

describe("the style setup's example videos", () => {
  test("studies up to three picked videos and shows the board they make", async () => {
    const user = page([
      video("u1", "Hook test.mp4"),
      video("u2", "Launch.mp4"),
      video("u3", "Tips.mp4"),
      video("u4", "Extra.mp4"),
      { ...video("u5", "Logo.png"), contentType: "image/png" },
    ]);
    answerQuery(api.style.styleSetup.examples, {
      videos: [{ name: "Hook test.mp4", status: "working", error: null }],
      finished: false,
      proposal: null,
    });
    mutationOf(api.style.styleSetup.studyExamples).mockResolvedValue("batch-1");
    await user.click(screen.getByRole("radio", { name: "Example videos" }));
    expect(screen.queryByText("Logo.png")).toBeNull();

    for (const name of ["Hook test.mp4", "Launch.mp4", "Tips.mp4"]) {
      await user.click(screen.getByRole("checkbox", { name }));
    }
    // A fourth cannot be picked.
    expect(screen.getByRole("checkbox", { name: "Extra.mp4" })).toHaveProperty("disabled", true);
    await user.click(screen.getByRole("button", { name: "Study my videos" }));
    expect(mutationOf(api.style.styleSetup.studyExamples)).toHaveBeenCalledWith({
      organizationId: TEAM.id,
      uploadIds: ["u1", "u2", "u3"],
    });
    const studying = await screen.findByRole("status", { name: "Studying your videos" });
    expect(within(studying).getByText("Studying…")).toBeTruthy();
  });

  test("turns the finished studies into a board marked as from the videos", async () => {
    const user = page([video("u1", "Hook test.mp4")]);
    answerQuery(api.style.styleSetup.examples, {
      videos: [{ name: "Hook test.mp4", status: "ready", error: null }],
      finished: true,
      proposal: proposalFromExamples([{ name: "Hook test.mp4", look: LOOK }]),
    });
    mutationOf(api.style.styleSetup.studyExamples).mockResolvedValue("batch-1");
    await user.click(screen.getByRole("radio", { name: "Example videos" }));
    await user.click(screen.getByRole("checkbox", { name: "Hook test.mp4" }));
    await user.click(screen.getByRole("button", { name: "Study my videos" }));

    const board = await screen.findByLabelText("Colours");
    expect(within(board).getByRole("textbox", { name: "Main colour value" })).toHaveProperty(
      "value",
      "#0F9D58",
    );
    expect(within(board).getByText("From your example videos")).toBeTruthy();
  });

  test("goes to the four questions when no video could be read", async () => {
    const user = page([video("u1", "Hook test.mp4")]);
    answerQuery(api.style.styleSetup.examples, {
      videos: [
        { name: "Hook test.mp4", status: "failed", error: "The agent could not be reached." },
      ],
      finished: true,
      proposal: null,
    });
    mutationOf(api.style.styleSetup.studyExamples).mockResolvedValue("batch-1");
    await user.click(screen.getByRole("radio", { name: "Example videos" }));
    await user.click(screen.getByRole("checkbox", { name: "Hook test.mp4" }));
    await user.click(screen.getByRole("button", { name: "Study my videos" }));
    expect(await screen.findByText(/None of those videos could be read/)).toBeTruthy();
    expect(screen.getByRole("radio", { name: "Four questions" })).toHaveProperty(
      "ariaChecked",
      "true",
    );
  });

  test("points to the Library when the team has no video yet", async () => {
    const user = page([]);
    await user.click(screen.getByRole("radio", { name: "Example videos" }));
    expect(screen.getByRole("link", { name: "Add one to your Library" }).getAttribute("href")).toBe(
      "/library",
    );
  });
});
