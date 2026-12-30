import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, test } from "vitest";

import { FolderRow, ItemBadge, ItemList, ItemRow, MetaLine, Pager, pageNumbers, usePages } from "./item-list";

function Numbers({ count }: { count: number }) {
  const items = Array.from({ length: count }, (_, n) => `Item ${n + 1}`);
  const { shown, pager } = usePages(items, `test-${count}`);
  return (
    <>
      <ItemList label="Things">
        {shown.map((item) => (
          <ItemRow key={item} name={item} href={`/things/${item}`} />
        ))}
      </ItemList>
      <Pager {...pager} noun="things" />
    </>
  );
}

describe("the card-row list", () => {
  test("a click on a status badge opens the row; a control among the badges stays its own", () => {
    const opened: string[] = [];
    const pressed: string[] = [];
    render(
      <ItemList label="Runs">
        <ItemRow
          name="Weekly clips"
          onOpen={() => opened.push("row")}
          badges={
            <>
              <ItemBadge dot="green">Done</ItemBadge>
              <button type="button" onClick={() => pressed.push("retry")}>
                Retry
              </button>
            </>
          }
        />
      </ItemList>,
    );
    fireEvent.click(screen.getByText("Done"));
    expect(opened).toEqual(["row"]);
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(pressed).toEqual(["retry"]);
    expect(opened).toEqual(["row"]);
  });

  test("a row that opens something darkens under a pointer cursor; one that doesn't stays still", () => {
    render(
      <ItemList label="Rows">
        <ItemRow name="Opens" onOpen={() => {}} />
        <ItemRow name="Just shown" />
      </ItemList>,
    );
    const opens = screen.getByRole("button", { name: "Opens" });
    expect(opens.closest("li")).toHaveClass("hover:bg-surface-hover", "cursor-pointer");
    expect(opens).toHaveClass("cursor-pointer");
    const still = screen.getByText("Just shown").closest("li");
    expect(still).not.toHaveClass("hover:bg-surface-hover");
    expect(still).not.toHaveClass("cursor-pointer");
  });

  test("a row's name opens it, with its facts under it and a menu on the right", () => {
    render(
      <ItemList label="Automations">
        <FolderRow
          name="Clio"
          href="/automations?folder=c1"
          meta={<MetaLine>3 automations</MetaLine>}
        />
        <ItemRow
          name="Daily reel"
          href="/automations/a1"
          meta={
            <MetaLine>
              <span>Last updated 2 weeks ago</span>
              <span>Created 5 November</span>
            </MetaLine>
          }
          menu={<span>Open</span>}
          menuLabel="More for Daily reel"
        />
      </ItemList>,
    );
    const list = screen.getByRole("list", { name: "Automations" });
    expect(list.querySelector("[data-folder]")).toHaveTextContent("Clio");
    expect(screen.getByRole("link", { name: "Daily reel" })).toHaveAttribute(
      "href",
      "/automations/a1",
    );
    expect(screen.getByText("Created 5 November")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "More for Daily reel" })).toBeInTheDocument();
  });

  test("a short list has no pages to step through", () => {
    render(<Numbers count={8} />);
    expect(screen.getAllByRole("listitem")).toHaveLength(8);
    expect(screen.queryByRole("navigation")).not.toBeInTheDocument();
  });

  test("a long list comes in pages, 25 to a page", () => {
    render(<Numbers count={56} />);
    expect(screen.getAllByRole("listitem")).toHaveLength(25);
    expect(screen.getByText("Total 56")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Page 3" }));
    expect(screen.getAllByRole("listitem")).toHaveLength(6);
    expect(screen.getByRole("button", { name: "Next page" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Previous page" }));
    expect(screen.getByRole("link", { name: "Item 26" })).toBeInTheDocument();
  });

  test("many pages show the ends and the ones around this page", () => {
    expect(pageNumbers(1, 5)).toEqual([1, 2, 3, 4, 5]);
    expect(pageNumbers(1, 20)).toEqual([1, 2, 3, 4, "gap", 20]);
    expect(pageNumbers(10, 20)).toEqual([1, "gap", 9, 10, 11, "gap", 20]);
    expect(pageNumbers(20, 20)).toEqual([1, "gap", 17, 18, 19, 20]);
  });
});
