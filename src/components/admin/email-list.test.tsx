import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, test, vi } from "vitest";

import { PagedList, SearchAndFilter, StatusCounts } from "./email-list";

// The parts the Subscribers and Beta Testers lists share.

describe("an admin list of people by email", () => {
  test("counts each status, with a dash until the counts load", () => {
    const statuses = { subscribed: { label: "Subscribed" }, pending: { label: "Not Confirmed" } };
    const { rerender } = render(<StatusCounts statuses={statuses} counts={undefined} />);
    expect(screen.getAllByText("–")).toHaveLength(2);
    rerender(<StatusCounts statuses={statuses} counts={{ subscribed: 1200, pending: 3 }} />);
    expect(screen.getByText("Subscribed").nextSibling).toHaveTextContent("1,200");
  });

  test("searches by email and filters by status", async () => {
    const onSearch = vi.fn();
    const onFilter = vi.fn();
    render(
      <SearchAndFilter
        search=""
        onSearch={onSearch}
        filter="all"
        onFilter={onFilter}
        options={[
          { value: "all", label: "All" },
          { value: "joined", label: "Joined" },
        ]}
      >
        <button type="button">Invite 2 waiting</button>
      </SearchAndFilter>,
    );
    await userEvent.type(screen.getByRole("textbox", { name: "Search by email" }), "a");
    expect(onSearch).toHaveBeenCalledWith("a");
    await userEvent.click(screen.getByRole("radio", { name: "Joined" }));
    expect(onFilter).toHaveBeenCalledWith("joined");
    expect(screen.getByRole("button", { name: "Invite 2 waiting" })).toBeInTheDocument();
  });

  test("says why the list is empty, and offers more while there is more", async () => {
    const onMore = vi.fn();
    const { rerender } = render(
      <PagedList status="Exhausted" empty="Nobody here yet." onMore={onMore}>
        <ul />
      </PagedList>,
    );
    expect(screen.getByText("Nobody here yet.")).toBeInTheDocument();
    rerender(
      <PagedList status="CanLoadMore" empty={null} onMore={onMore}>
        <ul aria-label="People" />
      </PagedList>,
    );
    expect(screen.getByRole("list", { name: "People" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Show more" }));
    expect(onMore).toHaveBeenCalled();
  });
});
