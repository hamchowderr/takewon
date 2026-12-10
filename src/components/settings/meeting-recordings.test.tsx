import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, test, vi } from "vitest";

import { BroughtInMeetings, PastRecordings } from "./meeting-recordings";

// The meeting recording lists Zoom, Teams and Google Meet share in Settings.

const at = new Date(new Date().getFullYear(), 2, 4, 15, 30).getTime();

describe("past recordings", () => {
  test("each one says when and how long, and can be brought in once", async () => {
    const onBring = vi.fn();
    const meetings = [
      { key: "m1", topic: "Weekly sync", startTime: at, minutes: 42, size: 0, brought: false },
      {
        key: "m2",
        topic: "Launch review",
        note: " · Shared with you",
        startTime: at,
        minutes: null,
        size: 0,
        brought: true,
      },
    ];
    render(
      <PastRecordings
        asking="Asking Zoom"
        empty="Nothing here."
        meetings={meetings}
        busy={null}
        onList={vi.fn()}
        onBring={onBring}
      />,
    );
    expect(screen.getByRole("button", { name: "Look Again" })).toBeEnabled();
    expect(screen.getByText(/42 min/)).toBeInTheDocument();
    expect(screen.getByText(/Shared with you/)).toBeInTheDocument();
    expect(screen.getByText("Brought in")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Bring in" }));
    expect(onBring).toHaveBeenCalledWith(meetings[0]);
  });

  test("while asking, the button says so; an empty list says why", () => {
    render(
      <PastRecordings
        asking="Asking OneDrive"
        empty="No Teams recordings in your OneDrive from the last 30 days."
        meetings={[]}
        busy="past"
        onList={vi.fn()}
        onBring={vi.fn()}
      />,
    );
    expect(screen.getByRole("button", { name: "Asking OneDrive" })).toBeDisabled();
    expect(
      screen.getByText("No Teams recordings in your OneDrive from the last 30 days."),
    ).toBeInTheDocument();
  });
});

describe("recordings brought in", () => {
  test("lists each with how it went, and nothing when there are none", () => {
    const { container, rerender } = render(<BroughtInMeetings service="Zoom" imports={[]} />);
    expect(container).toBeEmptyDOMElement();
    rerender(
      <BroughtInMeetings
        service="Zoom"
        imports={[
          { _id: "i1", topic: "Weekly sync", startTime: at, status: "done", error: null },
          { _id: "i2", topic: "Demo", startTime: at, status: "failed", error: "Too big" },
        ]}
      />,
    );
    expect(screen.getByRole("region", { name: "Brought in from Zoom" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "In the Library" })).toHaveAttribute(
      "href",
      "/library",
    );
    expect(screen.getByText("Did Not Come In")).toBeInTheDocument();
    expect(screen.getByText("Too big")).toBeInTheDocument();
  });
});
