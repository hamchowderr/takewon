import type { Id } from "@convex/_generated/dataModel";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ComponentProps } from "react";
import { describe, expect, test, vi } from "vitest";

import { TooltipProvider } from "@/components/ui/tooltip";

import { ClipWorkspace } from "./clip-workspace";
import type { RoomComment } from "./comment-panel";

const comment = (over: Partial<RoomComment> & { id: string }): RoomComment => ({
  parentId: null,
  version: 1,
  time: 0,
  body: "",
  authorId: "u1",
  authorName: "Maya Ortiz",
  createdAt: 1_700_000_000_000,
  resolved: false,
  mine: false,
  agent: null,
  ...over,
});

const COMMENTS = [
  comment({ id: "first", time: 1.5, body: "Trim the start" }),
  comment({ id: "second", version: 2, time: 3, body: "Better now" }),
  comment({ id: "answer", parentId: "second", version: 2, time: 3, body: "Thanks" }),
];

const CLIP = {
  _id: "clip1" as Id<"reviewClips">,
  title: "Opening hook",
  versions: [{ url: "https://files.example/v1.mp4" }, { url: "https://files.example/v2.mp4" }],
};

function setup(over: Partial<ComponentProps<typeof ClipWorkspace>> = {}) {
  const handlers = {
    onVersion: vi.fn(),
    onTyping: vi.fn(),
    onDelete: vi.fn(),
    onFocused: vi.fn(),
    save: vi.fn(async () => "new"),
  };
  render(
    <ClipWorkspace
      clip={CLIP}
      version={1}
      comments={COMMENTS}
      hidden={new Set()}
      people={[]}
      typing={[]}
      {...handlers}
      {...over}
    />,
    { wrapper: TooltipProvider },
  );
  return { ...handlers, user: userEvent.setup() };
}

describe("one clip beside its conversation", () => {
  test("shows only this version's comments, minus the ones just deleted", () => {
    setup({ hidden: new Set(["first"]) });
    expect(screen.queryByText("Trim the start")).not.toBeInTheDocument();
    expect(screen.queryByText("Better now")).not.toBeInTheDocument();
  });

  test("switches versions, and has no switch for a single version", async () => {
    const { onVersion, user } = setup({ label: "Clip 1 of 3 · " });
    expect(screen.getByText("Clip 1 of 3 ·")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Version 1" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await user.click(screen.getByRole("button", { name: "Version 2" }));
    expect(onVersion).toHaveBeenCalledWith(2);
  });

  test("a single version shows no switch", () => {
    setup({ clip: { ...CLIP, versions: CLIP.versions.slice(0, 1) } });
    expect(screen.queryByRole("group", { name: "Version" })).not.toBeInTheDocument();
  });

  test("a new comment is saved with its version and no thread", async () => {
    const { save, user } = setup();
    await user.type(
      screen.getByRole("textbox", { name: /^Comment at this moment/ }),
      "Louder music{Enter}",
    );
    expect(save).toHaveBeenCalledWith({
      body: "Louder music",
      time: 0,
      version: 1,
      parentId: undefined,
      drawing: undefined,
    });
  });

  test("opening at a reply on another version moves to that version first", () => {
    const { onVersion, onFocused } = setup({ focus: "answer" });
    expect(onVersion).toHaveBeenCalledWith(2);
    expect(onFocused).not.toHaveBeenCalled();
  });

  test("opening at a comment on this version reports its thread", () => {
    const { onVersion, onFocused } = setup({ focus: "first" });
    expect(onVersion).not.toHaveBeenCalled();
    expect(onFocused).toHaveBeenCalledWith("first");
    expect(screen.getByText("Trim the start")).toBeInTheDocument();
  });

  test("opening at a comment that is gone clears the mark", () => {
    const { onFocused } = setup({ focus: "missing" });
    expect(onFocused).toHaveBeenCalledWith(null);
  });
});
