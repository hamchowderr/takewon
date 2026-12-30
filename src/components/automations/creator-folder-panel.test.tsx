import { creatorFolderFills, STARTERS } from "@takewon/automation-core";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, test, vi } from "vitest";

import { renderInApp } from "@/test/render";

import { NodePanel } from "./node-panel";

const starter = STARTERS.find((each) => each.id === "ugc-ad-variants-from-creator-folders")!;
const variants = starter.nodes.find((node) => node.id === "variants_1")!;

function panel(setByTrigger: Record<string, string>) {
  renderInApp(
    <NodePanel
      node={variants}
      before={[]}
      startGivesFile
      filled={{}}
      setByTrigger={setByTrigger}
      brand={{}}
      music={[]}
      onChange={vi.fn()}
      onRemove={vi.fn()}
    />,
  );
}

describe("hook and ending takes from creator folders", () => {
  test("are asked for when the automation is started by hand", () => {
    panel({});
    expect(screen.getByRole("textbox", { name: /Hook take 2/ })).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: /Creator/ })).toBeInTheDocument();
  });

  test("say they come from each creator's folders, in one line each, with no boxes", async () => {
    panel(creatorFolderFills(variants, [starter.trigger]));
    expect(screen.queryByRole("textbox", { name: /Hook take 2/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("textbox", { name: /Creator/ })).not.toBeInTheDocument();
    const handled = screen.getByText("Handled for you").parentElement!;
    expect(handled).toHaveTextContent(/hook takes from their hooks folder/);
    expect(handled).toHaveTextContent(/endings from their endings folder/);
    expect(handled).toHaveTextContent(/name of the creator's folder/);
    expect(screen.getAllByText(/from their hooks folder/)).toHaveLength(1);
    // Not under More options either: each run sets them from the folders.
    await userEvent.setup().click(screen.getByRole("button", { name: "More options" }));
    expect(screen.queryByRole("textbox", { name: /Hook take 4/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("textbox", { name: /Ending take 1/ })).not.toBeInTheDocument();
  });
});
