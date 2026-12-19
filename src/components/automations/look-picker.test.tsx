import { api } from "@convex/_generated/api";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, test, vi } from "vitest";

import {
  actionOf,
  answerQuery,
  mutationOf,
  resetConvex,
  toastError,
  toastSuccess,
} from "@/test/convex";
import { renderInApp, TEAM } from "@/test/render";

import { nameFromLutFile } from "@/components/looks/add-lut";
import { StepForm } from "@/components/steps/step-form";

import { NodePanel } from "./node-panel";

const look = (name: string, captionStyle: string | null = null) => ({
  _id: name,
  name,
  frame: { shape: "square", fill: "bars", brightness: 0, contrast: 1, saturation: 1, warmth: 0 },
  captionStyle,
  shotSeconds: null,
  notes: "",
  sourceName: "x.mp4",
  sheetUrl: null,
  summary: `${name} summary`,
  at: 0,
});

function panel(input: Record<string, unknown> = {}) {
  const onChange = vi.fn();
  renderInApp(
    <NodePanel
      node={{ id: "step_1", kind: "step", stepId: "recipe-saved-look", input }}
      before={[]}
      startGivesFile
      filled={{}}
      brand={{}}
      music={[]}
      onChange={onChange}
      onRemove={vi.fn()}
    />,
  );
  return onChange;
}

describe("the Match A Saved Look step", () => {
  beforeEach(() => resetConvex());

  test("picks a saved look by name, never a typed one", async () => {
    answerQuery(api.style.looks.list, {
      canEdit: true,
      study: null,
      looks: [look("Cafe Reels", "Cafe Reels"), look("Square Bars")],
    });
    const onChange = panel();
    expect(
      screen.getByText(
        /Cafe Reels summary\. Copied from x\.mp4\. Its captions are the caption style "Cafe Reels"/,
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText("Nothing to set. This step works as it is.")).toBeNull();
    const user = userEvent.setup();
    await user.click(screen.getByLabelText("Look"));
    await user.click(await screen.findByRole("option", { name: "Square Bars" }));
    expect(onChange).toHaveBeenCalledWith({ input: { look: "Square Bars" } });
  });

  test("offers takewon's looks kits beside the team's own, even with none saved", async () => {
    answerQuery(api.style.looks.list, { canEdit: true, study: null, looks: [] });
    const onChange = panel();
    expect(screen.getByText(/Pick one of takewon's, or copy one/)).toBeInTheDocument();
    const user = userEvent.setup();
    await user.click(screen.getByLabelText("Look"));
    expect(await screen.findByRole("option", { name: "Warm Creator" })).toBeInTheDocument();
    await user.click(screen.getByRole("option", { name: "Moody Film" }));
    expect(onChange).toHaveBeenCalledWith({ input: { look: "Moody Film" } });
  });

  test("a picked takewon look says what it does", () => {
    answerQuery(api.style.looks.list, { canEdit: true, study: null, looks: [look("Square Bars")] });
    panel({ look: "moody film" });
    expect(screen.getByText(/Dark, cool colour, cut to fill the frame\./)).toBeInTheDocument();
    expect(screen.queryByText(/any more/)).toBeNull();
  });

  test("says plainly when the picked look was removed", () => {
    answerQuery(api.style.looks.list, { canEdit: true, study: null, looks: [look("Square Bars")] });
    panel({ look: "Gone" });
    expect(
      screen.getByText(
        'There is no look called "Gone" any more, so this step will stop. Pick another.',
      ),
    ).toBeInTheDocument();
  });
});

describe("trying Match A Saved Look on the Steps page", () => {
  beforeEach(() => resetConvex());

  test("picks the look from the team's looks and runs the step with it", async () => {
    answerQuery(api.style.looks.list, {
      canEdit: true,
      study: null,
      looks: [look("Cafe Reels"), look("Square Bars")],
    });
    const run = mutationOf(api.automations.jobs.run);
    const user = userEvent.setup();
    renderInApp(<StepForm stepId="recipe-saved-look" />);
    expect(screen.queryByRole("textbox", { name: /Which saved look/ })).toBeNull();
    await user.type(document.getElementById("field-video_url")!, "https://files.example/in.mp4");
    await user.click(screen.getByLabelText("Look"));
    await user.click(await screen.findByRole("option", { name: "Square Bars" }));
    await user.click(screen.getByRole("button", { name: "Run step" }));
    expect(run).toHaveBeenCalledWith({
      organizationId: TEAM.id,
      stepId: "recipe-saved-look",
      input: expect.objectContaining({
        video_url: "https://files.example/in.mp4",
        look: "Square Bars",
      }),
    });
  });
});

describe("adding your own LUT as a look", () => {
  beforeEach(() => {
    resetConvex();
    vi.unstubAllGlobals();
  });

  test("uploads a .cube file, names the look after it, and the step uses it", async () => {
    answerQuery(api.style.looks.list, { canEdit: true, study: null, looks: [look("Square Bars")] });
    mutationOf(api.style.lookLuts.uploadUrl).mockResolvedValue("https://dash.example/upload");
    actionOf(api.style.lookLuts.add).mockResolvedValue({ name: "Teal Orange Film" });
    const upload = vi.fn(async () => Response.json({ storageId: "file_1" }));
    vi.stubGlobal("fetch", upload);
    const onChange = panel();
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Add your own LUT" }));
    expect(screen.getByText(/A LUT is a colour recipe in a \.cube file/)).toBeInTheDocument();
    const cube = new File(["LUT_3D_SIZE 2"], "teal_orange-film.cube");
    await user.upload(screen.getByLabelText("LUT file"), cube);
    expect(screen.getByLabelText("Name the look")).toHaveValue("Teal Orange Film");
    await user.click(screen.getByRole("button", { name: "Add look" }));
    expect(upload).toHaveBeenCalledWith(
      "https://dash.example/upload",
      expect.objectContaining({ method: "POST", body: cube }),
    );
    expect(actionOf(api.style.lookLuts.add)).toHaveBeenCalledWith({
      organizationId: TEAM.id,
      file: "file_1",
      name: "Teal Orange Film",
    });
    expect(toastSuccess).toHaveBeenCalledWith('Saved the look "Teal Orange Film"');
    expect(onChange).toHaveBeenCalledWith({ input: { look: "Teal Orange Film" } });
  });

  test("says why a file can't be used", async () => {
    answerQuery(api.style.looks.list, { canEdit: true, study: null, looks: [] });
    mutationOf(api.style.lookLuts.uploadUrl).mockResolvedValue("https://dash.example/upload");
    actionOf(api.style.lookLuts.add).mockRejectedValue({
      data: {
        code: "invalid_input",
        message: "That file can't be used as a LUT. Some of its colours are missing.",
      },
    });
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ storageId: "file_1" })),
    );
    panel();
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Add your own LUT" }));
    await user.upload(screen.getByLabelText("LUT file"), new File(["x"], "broken.cube"));
    await user.click(screen.getByRole("button", { name: "Add look" }));
    expect(toastError).toHaveBeenCalledWith(
      expect.stringContaining("Some of its colours are missing"),
    );
  });

  test("a look made from a LUT says which file", () => {
    answerQuery(api.style.looks.list, {
      canEdit: true,
      study: null,
      looks: [
        {
          ...look("Teal"),
          lut: true,
          sourceName: "Teal.cube",
          summary: "Vertical, graded with your LUT",
        },
      ],
    });
    panel({ look: "Teal" });
    expect(
      screen.getByText(/Vertical, graded with your LUT\. Made from Teal\.cube\./),
    ).toBeInTheDocument();
  });

  test("is offered beside a copy that failed, not beside one still being worked on", () => {
    const study = {
      _id: "study_1",
      uploadId: "up_1",
      sourceName: "Cafe sample.mp4",
      sheetUrl: null,
      proposal: null,
      summary: null,
    };
    answerQuery(api.style.looks.list, {
      canEdit: true,
      looks: [],
      study: { ...study, status: "failed", error: "The agent could not be reached." },
    });
    panel();
    expect(screen.getByRole("button", { name: "Add your own LUT" })).toBeInTheDocument();
    resetConvex();
    answerQuery(api.style.looks.list, {
      canEdit: true,
      looks: [],
      study: { ...study, status: "working", error: null },
    });
    panel();
    expect(screen.getAllByRole("button", { name: "Add your own LUT" })).toHaveLength(1);
  });

  test("only owners and admins see it", () => {
    answerQuery(api.style.looks.list, {
      canEdit: false,
      study: null,
      looks: [look("Square Bars")],
    });
    panel();
    expect(screen.queryByRole("button", { name: "Add your own LUT" })).toBeNull();
  });

  test("names a look from its file", () => {
    expect(nameFromLutFile("teal_orange-film.cube")).toBe("Teal Orange Film");
    expect(nameFromLutFile("Kodak 2383.CUBE")).toBe("Kodak 2383");
    expect(nameFromLutFile(".cube")).toBe("My LUT");
  });
});
