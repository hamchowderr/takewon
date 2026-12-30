import { api } from "@convex/_generated/api";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, test } from "vitest";

import { TooltipProvider } from "@/components/ui/tooltip";
import { actionOf, answerQuery, mutationOf, toastPlain } from "@/test/convex";

import { SharedReview } from "./shared-review.paid";

const TOKEN = "a".repeat(64);
const KEY = "takewon:share-guest";

const room = (over: Record<string, unknown> = {}) => ({
  title: "Weekly clips",
  teamName: "Salt House",
  brand: { logo: null, color: null },
  status: "open",
  allowVerdict: true,
  verdict: null,
  decidedByClient: false,
  clips: [
    {
      _id: "clip_a",
      title: "Opening hello",
      versions: [{ url: "https://files.example/a.mp4", addedAt: 1 }],
    },
  ],
  ...over,
});

const note = (over: Record<string, unknown>) => ({
  parentId: null,
  version: 1,
  time: 2,
  body: "",
  authorId: "guest:riley-browser-0001",
  authorName: "Riley",
  createdAt: 1_700_000_000_000,
  resolved: false,
  client: true,
  mine: true,
  agent: null,
  ...over,
});

function open(value: unknown = room(), comments: unknown[] = []) {
  answerQuery(api.paid.sharedReview.room, value);
  answerQuery(api.paid.sharedReview.comments, comments);
  const view = render(
    <TooltipProvider>
      <SharedReview token={TOKEN} />
    </TooltipProvider>,
  );
  return { ...view, user: userEvent.setup() };
}

function signedAs(name = "Riley") {
  window.localStorage.setItem(KEY, JSON.stringify({ id: "riley-browser-0001", name }));
}

beforeEach(() => window.localStorage.clear());

describe("a review shared with a client", () => {
  test("says plainly when the link no longer works", () => {
    open(null);
    expect(screen.getByRole("heading", { name: "This review is no longer shared" })).toBeVisible();
  });

  test("says a link ran out after 30 days and can be renewed", () => {
    answerQuery(api.paid.sharedReview.ended, "expired");
    open(null);
    expect(screen.getByRole("heading", { name: "This review is no longer shared" })).toBeVisible();
    expect(screen.getByText(/Review links stop working after 30 days/)).toBeVisible();
  });

  test("says the review is approved when that closed the link", () => {
    answerQuery(api.paid.sharedReview.ended, "approved");
    open(null);
    expect(screen.getByRole("heading", { name: "This review is approved" })).toBeVisible();
  });

  test("asks for a name first, and keeps it for next time", async () => {
    const { user } = open();
    expect(screen.getByText("Salt House will see this name beside your comments.")).toBeVisible();
    expect(screen.getByRole("button", { name: "Continue" })).toBeDisabled();
    await user.type(screen.getByLabelText("Your name"), "  Riley   Client ");
    await user.click(screen.getByRole("button", { name: "Continue" }));
    expect(screen.getByText("Reviewing as Riley Client")).toBeVisible();
    const kept = JSON.parse(window.localStorage.getItem(KEY)!);
    expect(kept.name).toBe("Riley Client");
    expect(kept.id).toMatch(/^[A-Za-z0-9-]{16,64}$/);
  });

  test("the client sees the clip and comments in the same full-width row as the team", () => {
    signedAs();
    open();
    const stage = screen.getByRole("region", { name: "Clip" });
    expect(stage.parentElement).toHaveClass("stage-row");
    expect(stage.parentElement).toBe(
      screen.getByRole("region", { name: "Comments" }).parentElement,
    );
  });

  test("the client can compare two versions of a clip side by side", async () => {
    signedAs();
    const { user } = open(
      room({
        clips: [
          {
            _id: "clip_a",
            title: "Opening hello",
            versions: [
              { url: "https://files.example/a.mp4", addedAt: 1 },
              { url: "https://files.example/a-v2.mp4", addedAt: 2 },
            ],
          },
        ],
      }),
    );
    await user.click(screen.getByRole("button", { name: "Compare" }));
    const compare = screen.getByRole("region", { name: "Compare versions" });
    expect(compare.querySelectorAll("video")).toHaveLength(2);
    await user.click(within(compare).getByRole("button", { name: "Done comparing" }));
    expect(screen.getByRole("region", { name: "Clip" })).toBeInTheDocument();
  });

  test("a comment is sent with the link, the client's name and the moment", async () => {
    signedAs();
    const { user, container } = open();
    expect(screen.getByRole("heading", { name: "Weekly clips" })).toBeVisible();
    expect(screen.getByText("Salt House")).toBeVisible();
    const player = container.querySelector("video")!;
    Object.defineProperty(player, "currentTime", { value: 4.5, writable: true });
    const box = screen.getByRole("textbox", { name: "Comment at this moment" });
    await user.type(box, "Bigger logo please{Enter}");
    expect(mutationOf(api.paid.sharedReview.comment)).toHaveBeenCalledWith({
      token: TOKEN,
      guestId: "riley-browser-0001",
      name: "Riley",
      clipId: "clip_a",
      body: "Bigger logo please",
      time: 4.5,
      version: 1,
      parentId: undefined,
    });
  });

  test("shows threads without resolving or tagging, marks the client's, and lets them delete their own", async () => {
    signedAs();
    const { user } = open(room(), [
      note({ id: "c1", body: "Bigger logo please" }),
      note({
        id: "r1",
        parentId: "c1",
        body: "On it",
        authorId: "u1",
        authorName: "Maya Ortiz",
        client: false,
        mine: false,
      }),
    ]);
    const comments = screen.getByRole("region", { name: "Comments" });
    expect(within(comments).getByText("Client")).toBeVisible();
    expect(within(comments).queryByRole("button", { name: "Resolve" })).toBeNull();
    expect(within(comments).getAllByRole("button", { name: "Delete your comment" })).toHaveLength(
      1,
    );
    await user.click(within(comments).getByRole("button", { name: "Delete your comment" }));
    expect(within(comments).queryByText("Bigger logo please")).toBeNull();
    expect(mutationOf(api.paid.sharedReview.removeComment)).not.toHaveBeenCalled();
    const [, options] = toastPlain.mock.lastCall as [string, { onAutoClose: () => void }];
    act(() => options.onAutoClose());
    expect(mutationOf(api.paid.sharedReview.removeComment)).toHaveBeenCalledWith({
      token: TOKEN,
      guestId: "riley-browser-0001",
      commentId: "c1",
    });
    await user.type(screen.getByRole("textbox", { name: "Comment at this moment" }), "@");
    expect(screen.queryByRole("option")).toBeNull();
  });

  test("lets the client approve or ask for changes when the team allows it", async () => {
    signedAs();
    const { user } = open();
    await user.click(screen.getByRole("button", { name: "Approve" }));
    expect(mutationOf(api.paid.sharedReview.verdict)).toHaveBeenCalledWith({
      token: TOKEN,
      guestId: "riley-browser-0001",
      name: "Riley",
      approved: true,
    });
  });

  test("shows what they said, hides the buttons when not asked, and shows the team's decision", () => {
    signedAs();
    const first = open(room({ verdict: { name: "Riley", approved: false, at: 1 } }));
    expect(screen.getByRole("status")).toHaveTextContent("Riley asked for changes");
    expect(screen.getByRole("button", { name: "Ask for changes" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(screen.getByRole("button", { name: "Approve" })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
    first.unmount();

    const second = open(room({ allowVerdict: false }));
    expect(screen.queryByRole("button", { name: "Approve" })).toBeNull();
    second.unmount();

    const third = open(room({ status: "rejected" }));
    expect(screen.getByText("The team is making changes")).toBeVisible();
    third.unmount();

    open(room({ status: "approved" }));
    expect(screen.getByText("Approved by the team")).toBeVisible();
    expect(screen.queryByRole("button", { name: "Approve" })).toBeNull();
  });

  test("says the client decided when their verdict closed an approval step's room", () => {
    signedAs();
    const verdict = { name: "Riley", approved: true, at: 1 };
    const first = open(room({ status: "approved", decidedByClient: true, verdict }));
    expect(screen.getByText("Approved by Riley")).toBeVisible();
    expect(screen.queryByText("Approved by the team")).toBeNull();
    first.unmount();

    const changes = { ...verdict, approved: false };
    open(room({ status: "rejected", decidedByClient: true, verdict: changes }));
    expect(screen.getByText("Riley asked for changes")).toBeVisible();
  });
});

describe("a shared review in the team's look", () => {
  beforeEach(() => window.localStorage.clear());

  test("wears the team's colour and shows its uploaded logo, asked for with the link", async () => {
    signedAs();
    const logoLink = actionOf(api.paid.sharedReview.logoLink).mockResolvedValue(
      "https://files.example/salt-house.png?signed",
    );
    const { container } = open(room({ brand: { logo: "upload:u1", color: "#FFCC00" } }));
    const logo = await screen.findByRole("img", { name: "Salt House" });
    expect(logo).toHaveAttribute("src", "https://files.example/salt-house.png?signed");
    expect(logoLink).toHaveBeenCalledWith({ token: TOKEN });
    const frame = container.querySelector("[style]") as HTMLElement;
    expect(frame.style.getPropertyValue("--brand")).toBe("#FFCC00");
  });

  test("shows the team's logo on the name step too", async () => {
    actionOf(api.paid.sharedReview.logoLink).mockResolvedValue("https://files.example/s.png");
    open(room({ brand: { logo: "upload:u1", color: null } }));
    expect(screen.getByRole("heading", { name: "Before you start" })).toBeVisible();
    expect(await screen.findByRole("img", { name: "Salt House" })).toBeVisible();
  });
});

describe("drawing on the frame from a share link", () => {
  test("the client picks a tool under the clip, marks it, and the mark goes with the comment", async () => {
    signedAs();
    const { user, container } = open();
    const player = container.querySelector("video")!;
    await player.play();
    Object.defineProperty(player, "currentTime", { value: 3, writable: true });

    // The tools are always there, under the timeline, which stays in place.
    const tools = screen.getByRole("toolbar", { name: "Mark the frame" });
    expect(screen.getByRole("slider", { name: "Position in the clip" })).toBeInTheDocument();
    await user.click(within(tools).getByRole("button", { name: "Box" }));
    expect(player.paused).toBe(true);
    await user.click(within(tools).getByRole("button", { name: "Blue" }));
    expect(within(tools).getByRole("button", { name: "Blue" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );

    const area = screen.getByRole("img", { name: /Drawing area/ }) as unknown as SVGSVGElement;
    area.getBoundingClientRect = () =>
      ({ left: 0, top: 0, width: 100, height: 100, right: 100, bottom: 100 }) as DOMRect;
    const fire = (type: string, x: number, y: number) =>
      fireEvent(area, new MouseEvent(type, { bubbles: true, button: 0, clientX: x, clientY: y }));
    fire("pointerdown", 10, 20);
    fire("pointermove", 40, 60);
    fire("pointerup", 40, 60);

    // The comment box takes the cursor and names what was marked.
    const box = screen.getByRole("textbox", { name: "Comment at this moment" });
    expect(box).toHaveFocus();
    const comments = screen.getByRole("region", { name: "Comments" });
    expect(within(comments).getByText("Box")).toBeInTheDocument();
    await user.type(box, "Logo goes here{Enter}");
    expect(mutationOf(api.paid.sharedReview.comment)).toHaveBeenCalledWith(
      expect.objectContaining({
        body: "Logo goes here",
        time: 3,
        drawing: [{ tool: "box", color: "blue", points: [0.1, 0.2, 0.4, 0.6] }],
      }),
    );
    expect(within(comments).queryByText("Box")).not.toBeInTheDocument();
    expect(within(tools).getByRole("button", { name: "Box" })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
  });

  test("a spot is one click, numbered on the frame", async () => {
    signedAs();
    const { user, container } = open();
    const tools = screen.getByRole("toolbar", { name: "Mark the frame" });
    await user.click(within(tools).getByRole("button", { name: "Spot" }));
    expect(within(tools).getByRole("status")).toHaveTextContent("Click the frame");
    const area = screen.getByRole("img", { name: /click the picture to mark a spot/ });
    for (const x of [10, 50]) {
      fireEvent(area, new MouseEvent("pointerdown", { bubbles: true, button: 0, clientX: x }));
    }
    const spots = container.querySelectorAll('[data-shape="spot"]');
    expect([...spots].map((spot) => spot.textContent)).toEqual(["1", "2"]);
    expect(
      within(screen.getByRole("region", { name: "Comments" })).getByText("2 marks"),
    ).toBeInTheDocument();
  });

  test("undo, clear and remove take marks back before sending, and Escape stops marking", async () => {
    signedAs();
    const { user } = open();
    const tools = screen.getByRole("toolbar", { name: "Mark the frame" });
    expect(within(tools).queryByRole("button", { name: "Undo" })).toBeNull();
    await user.click(within(tools).getByRole("button", { name: "Pen" }));
    const area = screen.getByRole("img", { name: /Drawing area/ });
    const line = () => {
      for (const [type, x] of [
        ["pointerdown", 1],
        ["pointermove", 30],
        ["pointerup", 30],
      ] as const) {
        fireEvent(area, new MouseEvent(type, { bubbles: true, button: 0, clientX: x, clientY: 0 }));
      }
    };
    line();
    line();
    line();
    await user.click(within(tools).getByRole("button", { name: "Undo" }));
    const comments = screen.getByRole("region", { name: "Comments" });
    expect(within(comments).getByText("2 marks")).toBeInTheDocument();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("img", { name: /Drawing area/ })).toBeNull();
    await user.click(within(comments).getByRole("button", { name: "Remove the marks" }));
    expect(within(comments).queryByText(/marks/)).toBeNull();
    expect(within(tools).queryByRole("button", { name: "Clear" })).toBeNull();
  });

  test("a thread with a drawing shows it over the clip when picked", async () => {
    signedAs();
    const { user, container } = open(room(), [
      note({
        id: "c1",
        body: "This corner",
        time: 2,
        drawing: [{ tool: "box", color: "red", points: [0.1, 0.1, 0.3, 0.3] }],
      }),
    ]);
    const comments = screen.getByRole("region", { name: "Comments" });
    expect(within(comments).getByRole("img", { name: "Has a drawing on the frame" })).toBeVisible();
    expect(container.querySelector('[data-drawing="showing"]')).toBeNull();
    await user.click(within(comments).getByText("This corner"));
    const shown = container.querySelector('[data-drawing="showing"]')!;
    expect(shown.querySelector('[data-shape="box"]')).not.toBeNull();
    expect(container.querySelector("video")!.currentTime).toBe(2);
  });
});
