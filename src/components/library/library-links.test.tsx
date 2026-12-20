import { api } from "@convex/_generated/api";
import { screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, test } from "vitest";

import { actionOf, answerQuery } from "@/test/convex";
import { renderInApp } from "@/test/render";

import { LibraryItemView } from "./library-item-view";
import { useLibraryLinks } from "./library-media";
import { DETAIL, setUpLibrary } from "./library.test-utils";

/** Signed links to library files: asked for once per tab, and early on a file's page. */

beforeEach(setUpLibrary);

function Links({ ids }: { ids: string[] }) {
  const links = useLibraryLinks(
    "team_1",
    ids.map((id) => ({ _id: id as never, kind: "video" as const })),
  );
  return <p data-testid="links">{ids.map((id) => links.get(id as never) ?? "-").join(" ")}</p>;
}

describe("library file links", () => {
  test("a file page asks for its link before its record has arrived", async () => {
    // library.get is left unanswered: the record is still on its way.
    renderInApp(<LibraryItemView itemId={"i1" as never} />);
    await waitFor(() =>
      expect(actionOf(api.library.library.previewLinks)).toHaveBeenCalledWith({
        organizationId: "team_1",
        itemIds: ["i1"],
      }),
    );
  });

  test("a file opened from the list plays with the link the list already signed", async () => {
    const list = renderInApp(<Links ids={["i1", "i2"]} />);
    await waitFor(() =>
      expect(screen.getByTestId("links").textContent).toBe(
        "https://r2.example/i1 https://r2.example/i2",
      ),
    );
    list.unmount();
    actionOf(api.library.library.previewLinks).mockClear();

    answerQuery(api.library.library.get, DETAIL);
    renderInApp(<LibraryItemView itemId={"i1" as never} />);
    expect(screen.getByTestId("library-player").getAttribute("src")).toBe("https://r2.example/i1");
    expect(actionOf(api.library.library.previewLinks)).not.toHaveBeenCalled();
  });

  test("two places asking for one file at once share a single request", async () => {
    renderInApp(
      <>
        <Links ids={["i1"]} />
        <Links ids={["i1"]} />
      </>,
    );
    await waitFor(() =>
      expect(screen.getAllByTestId("links").map((one) => one.textContent)).toEqual([
        "https://r2.example/i1",
        "https://r2.example/i1",
      ]),
    );
    expect(actionOf(api.library.library.previewLinks)).toHaveBeenCalledTimes(1);
  });
});
