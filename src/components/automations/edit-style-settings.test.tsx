import { api } from "@convex/_generated/api";
import { BUILTIN_ENTRIES, builtinEntry, type StyleEntry } from "@takewon/style-library";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, test, vi } from "vitest";

import { answerQuery } from "@/test/convex";
import { renderInApp, TEAM } from "@/test/render";

import { NodePanel } from "./node-panel";
import { editStyleLine } from "./node-look";
import { nodeLook } from "./node-look";

type PanelNode = Parameters<typeof NodePanel>[0]["node"];

const ourTalk: StyleEntry = {
  ...builtinEntry("builtin:edit_style/keynote")!,
  id: "saved:s1",
  name: "Our Talk",
  summary: "Our own talk style.",
  owner: { level: "team", organizationId: TEAM.id },
};

function panel(
  input: Record<string, unknown> = {},
  extra: StyleEntry[] = [],
  teamDefault: { id: string; name: string; strength: string } | null = null,
) {
  answerQuery(api.style.styleLibrary.list, {
    entries: [...BUILTIN_ENTRIES, ...extra],
    clients: {},
  });
  answerQuery(api.style.editStyleDefault.get, { style: teamDefault, canEdit: true });
  const onChange = vi.fn();
  const node: PanelNode = { id: "style_1", kind: "edit-style", input };
  renderInApp(
    <NodePanel
      node={node}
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

describe("the Edit In A Style step", () => {
  test("with no style, follows the upload's, and links to every style", () => {
    panel();
    expect(screen.getAllByText("Edit In A Style").length).toBeGreaterThan(0);
    expect(screen.getByRole("combobox", { name: "Style" })).toHaveTextContent(
      "The upload's, or your team's default",
    );
    expect(screen.getByText(/Your team has no default style/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Effects" })).toHaveAttribute(
      "href",
      "/effects?tab=edit-styles",
    );
    expect(screen.getByRole("radio", { name: "Normal" })).toBeChecked();
  });

  test("lists Takewon's styles by how they were filmed, and the team's own", async () => {
    const user = userEvent.setup();
    const onChange = panel({}, [ourTalk]);
    await user.click(screen.getByRole("combobox", { name: "Style" }));
    expect(screen.getByText("Sit-down")).toBeInTheDocument();
    expect(screen.getByText("Saved by your team")).toBeInTheDocument();
    expect(screen.getAllByRole("option")).toHaveLength(14);
    await user.click(screen.getByRole("option", { name: "Boardroom" }));
    expect(onChange).toHaveBeenLastCalledWith({
      input: { style: "builtin:edit_style/boardroom" },
    });
  });

  test("says what the steps after it will do, at the strength picked", async () => {
    const user = userEvent.setup();
    const onChange = panel({ style: "builtin:edit_style/boardroom", strength: "strong" });
    expect(screen.getByRole("combobox", { name: "Style" })).toHaveTextContent("Boardroom");
    expect(screen.getByText(/Cut: pauses over 0.35s taken down to 0.14s/)).toBeInTheDocument();
    expect(screen.getByText("Captions: Clean.")).toBeInTheDocument();
    expect(
      screen.getByText(/A setting you change on a step yourself always wins/),
    ).toBeInTheDocument();
    await user.click(screen.getByRole("radio", { name: "Light" }));
    expect(onChange).toHaveBeenLastCalledWith({
      input: { style: "builtin:edit_style/boardroom", strength: "light" },
    });
  });

  test("says when its style is no longer in the library", () => {
    panel({ style: "saved:gone" });
    expect(screen.getByText(/no longer in your library/)).toBeInTheDocument();
  });

  test("shows its style and strength on the canvas", () => {
    expect(nodeLook({ kind: "edit-style", input: {} }).kind).toBe("The upload's or team's style");
    expect(editStyleLine({ style: "builtin:edit_style/rapid-fire", strength: "light" })).toBe(
      "Rapid Fire, Light",
    );
  });

  test("with no style picked, uses the team's default and says so", async () => {
    const user = userEvent.setup();
    const onChange = panel({}, [], {
      id: "builtin:edit_style/boardroom",
      name: "Boardroom",
      strength: "strong",
    });
    expect(
      screen.getByText(/picked when a file is uploaded, or else your team's default, Boardroom/),
    ).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Strong" })).toBeChecked();
    expect(screen.getByText(/Cut: pauses over 0.35s/)).toBeInTheDocument();
    // Normal on such a step is kept, so the team's Strong does not come back.
    await user.click(screen.getByRole("radio", { name: "Normal" }));
    expect(onChange).toHaveBeenLastCalledWith({ input: { strength: "normal" } });
  });

  test("a picked style can be taken off, to follow the upload's again", async () => {
    const user = userEvent.setup();
    const onChange = panel({ style: "builtin:edit_style/boardroom", strength: "strong" });
    await user.click(screen.getByRole("combobox", { name: "Style" }));
    await user.click(screen.getByRole("option", { name: "The upload's, or your team's default" }));
    expect(onChange).toHaveBeenLastCalledWith({ input: { strength: "strong" } });
  });
});
