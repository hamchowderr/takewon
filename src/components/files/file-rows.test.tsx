import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, test, vi } from "vitest";

import { Table, TableBody, TableHeader, TableRow } from "@/components/ui/table";

import { EntryMenu, SortHead } from "./file-rows";

describe("a sortable column heading", () => {
  function renderHead(sort: { by: "name" | "size" | "changed"; down: boolean }) {
    const onSort = vi.fn();
    render(
      <Table>
        <TableHeader>
          <TableRow>
            <SortHead by="size" label="Size" sort={sort} onSort={onSort} />
          </TableRow>
        </TableHeader>
        <TableBody />
      </Table>,
    );
    return onSort;
  }

  test("sorts by its column, largest first", () => {
    const onSort = renderHead({ by: "name", down: false });
    fireEvent.click(screen.getByRole("button", { name: "Size" }));
    expect(onSort).toHaveBeenCalledWith({ by: "size", down: true });
  });

  test("flips the order when pressed again, and says which way it sorts", () => {
    const onSort = renderHead({ by: "size", down: true });
    expect(screen.getByRole("columnheader")).toHaveAttribute("aria-sort", "descending");
    fireEvent.click(screen.getByRole("button", { name: "Size" }));
    expect(onSort).toHaveBeenCalledWith({ by: "size", down: false });
  });
});

describe("a row's actions", () => {
  const handlers = () => ({
    onRename: vi.fn(),
    onMove: vi.fn(),
    onDelete: vi.fn(),
  });

  test("a file offers download and copy link", async () => {
    const onDownload = vi.fn();
    render(
      <EntryMenu name="clip.mp4" onDownload={onDownload} onCopyLink={vi.fn()} {...handlers()} />,
    );
    await userEvent.click(screen.getByRole("button", { name: "Actions for clip.mp4" }));
    await userEvent.click(screen.getByRole("menuitem", { name: "Download" }));
    expect(onDownload).toHaveBeenCalled();
  });

  test("a folder offers only rename, move and delete", async () => {
    const props = handlers();
    render(<EntryMenu name="Shoots" {...props} />);
    await userEvent.click(screen.getByRole("button", { name: "Actions for Shoots" }));
    expect(screen.queryByRole("menuitem", { name: "Download" })).toBeNull();
    await userEvent.click(screen.getByRole("menuitem", { name: "Delete" }));
    expect(props.onDelete).toHaveBeenCalled();
  });
});
