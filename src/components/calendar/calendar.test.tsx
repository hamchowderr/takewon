import { api } from "@convex/_generated/api";
import { fireEvent, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { actionOf, answerQuery, mutationOf, pushed } from "@/test/convex";
import { windowWidth } from "@/test/media";
import { pick, renderInApp, TEAM } from "@/test/render";

import { CalendarView } from "./calendar-view";
import { landing, viewTitle, visibleDays } from "./dates";

// Thursday 19 November 2026, 9:00 in the test machine's own time zone.
const NOW = new Date(2026, 10, 19, 9, 0).getTime();
const local = (day: number, hour: number, minute = 0) =>
  new Date(2026, 10, day, hour, minute).getTime();

const post = (over: Record<string, unknown>) => ({
  _id: "post1",
  title: "Episode 12 teaser",
  platform: "instagram",
  at: local(20, 15, 30),
  queued: false,
  status: "planned",
  postedAt: null,
  fromSlot: false,
  file: null,
  client: null,
  ...over,
});

const due = (over: Record<string, unknown>) => ({
  _id: "slot1",
  label: "Short 1",
  kind: "short",
  status: "in_progress",
  dueAt: local(24, 17),
  project: { _id: "p1", name: "Episode 12" },
  ...over,
});

function answer({
  range = {},
  waiting = {},
  slots = [],
}: {
  range?: Record<string, unknown>;
  waiting?: Record<string, unknown>;
  slots?: unknown[];
} = {}) {
  const asked: Record<string, unknown>[] = [];
  // Convex hands back the same answer until the data changes; so does this stand-in.
  const answers = new Map<string, unknown>();
  answerQuery(api.storyboards.calendar.range, (args: Record<string, unknown>) => {
    const key = JSON.stringify(args);
    if (!answers.has(key)) {
      asked.push(args);
      answers.set(key, {
        posts: [post({})],
        due: [due({})],
        openSlots: [],
        runs: [],
        repeating: [],
        rights: [],
        ...range,
      });
    }
    return answers.get(key);
  });
  answerQuery(api.storyboards.calendar.waiting, { posts: [], deliverables: [], ...waiting });
  answerQuery(api.storyboards.calendar.slots, slots);
  answerQuery(api.team.clients.list, []);
  return asked;
}

const day = (date: number) =>
  document.querySelector<HTMLElement>(`[data-day="2026-11-${String(date).padStart(2, "0")}"]`)!;

beforeEach(() => {
  window.localStorage.clear();
});

describe("calendar dates", () => {
  test("a month shows whole weeks, Sunday first", () => {
    const { days, from, to } = visibleDays("month", new Date(NOW));
    expect(days).toHaveLength(35);
    expect(from).toEqual(new Date(2026, 10, 1));
    expect(to).toEqual(new Date(2026, 11, 6));
    expect(viewTitle("month", new Date(NOW))).toMatch(/November 2026/);
  });

  test("a dropped item keeps its time of day, or takes the hour it is dropped on", () => {
    const target = new Date(2026, 10, 25);
    expect(landing(target, local(20, 15, 30), null, 10)).toBe(local(25, 15, 30));
    expect(landing(target, null, null, 10)).toBe(local(25, 10));
    expect(landing(target, local(20, 15, 30), 8, 10)).toBe(local(25, 8, 30));
  });
});

describe("the Calendar", () => {
  test("asks for the weeks of this month and shows what is planned on its day", () => {
    const asked = answer({
      range: {
        runs: [{ automationId: "a1", name: "Morning digest", at: local(21, 8) }],
        repeating: [{ automationId: "a2", name: "Folder sweep", minutes: 15 }],
        openSlots: [{ slotId: "s1", platform: "tiktok", at: local(23, 10) }],
      },
    });
    renderInApp(<CalendarView now={NOW} />);
    expect(asked[0]).toEqual({
      organizationId: TEAM.id,
      from: new Date(2026, 10, 1).getTime(),
      to: new Date(2026, 11, 6).getTime(),
    });
    expect(screen.getByRole("heading", { name: /November 2026/ })).toBeInTheDocument();
    expect(
      within(day(20)).getByRole("button", { name: /Episode 12 teaser, Instagram at/ }),
    ).toBeInTheDocument();
    expect(
      within(day(24)).getByRole("button", { name: "Short 1 for Episode 12, due" }),
    ).toBeInTheDocument();
    expect(
      within(day(21)).getByRole("button", { name: /Morning digest runs at/ }),
    ).toBeInTheDocument();
    expect(
      within(day(23)).getByRole("button", { name: /Open slot for TikTok/ }),
    ).toBeInTheDocument();
    // A run every 15 minutes shows once on each day from today, not on days gone by.
    expect(
      within(day(19)).getByRole("button", { name: "Folder sweep runs every 15 minutes" }),
    ).toBeInTheDocument();
    expect(within(day(18)).queryByText("Folder sweep")).toBeNull();
  });

  test("moves between months and back to today", async () => {
    const asked = answer();
    renderInApp(<CalendarView now={NOW} />);
    await userEvent.click(screen.getByRole("button", { name: "Next Month" }));
    expect(screen.getByRole("heading", { name: /December 2026/ })).toBeInTheDocument();
    expect(asked.at(-1)).toMatchObject({ from: new Date(2026, 10, 29).getTime() });
    await userEvent.click(screen.getByRole("button", { name: "Today" }));
    expect(screen.getByRole("heading", { name: /November 2026/ })).toBeInTheDocument();
  });

  test("dragging a post to another day keeps its time; dragging it to the side list takes it off", () => {
    answer();
    renderInApp(<CalendarView now={NOW} />);
    const move = mutationOf(api.storyboards.calendar.movePost);
    const chip = within(day(20)).getByRole("button", { name: /Episode 12 teaser/ });
    fireEvent.dragStart(chip);
    fireEvent.dragOver(day(26));
    fireEvent.drop(day(26));
    expect(move).toHaveBeenCalledWith({ postId: "post1", at: local(26, 15, 30) });

    fireEvent.dragStart(chip);
    const side = screen.getByRole("complementary", { name: "Side list" });
    expect(within(side).getByText(/Drop here to take it off/)).toBeInTheDocument();
    fireEvent.dragOver(side);
    fireEvent.drop(side);
    expect(move).toHaveBeenLastCalledWith({ postId: "post1", at: null });
  });

  test("dragging from the side list puts a post on the day at 10 and a project slot due that day", () => {
    answer({
      waiting: {
        posts: [post({ _id: "post2", title: "Behind the scenes", at: null, platform: "youtube" })],
        deliverables: [
          due({ _id: "slot2", label: "Episode thumbnail", kind: "thumbnail", dueAt: null }),
        ],
      },
    });
    renderInApp(<CalendarView now={NOW} />);
    const side = screen.getByRole("complementary", { name: "Side list" });
    fireEvent.dragStart(within(side).getByRole("button", { name: /Behind the scenes/ }));
    fireEvent.drop(day(27));
    expect(mutationOf(api.storyboards.calendar.movePost)).toHaveBeenCalledWith({
      postId: "post2",
      at: local(27, 10),
    });

    fireEvent.dragStart(within(side).getByRole("button", { name: /Episode thumbnail/ }));
    fireEvent.drop(day(30));
    expect(mutationOf(api.storyboards.calendar.setDue)).toHaveBeenCalledWith({
      deliverableId: "slot2",
      dueAt: local(30, 17),
    });
  });

  test("a slot dropped on its own day stays; dragged to the side list its due date is cleared", () => {
    answer();
    renderInApp(<CalendarView now={NOW} />);
    const setDue = mutationOf(api.storyboards.calendar.setDue);
    const chip = within(day(24)).getByRole("button", { name: /Short 1/ });
    fireEvent.dragStart(chip);
    fireEvent.drop(day(24));
    expect(setDue).not.toHaveBeenCalled();

    fireEvent.dragStart(chip);
    fireEvent.drop(screen.getByRole("complementary", { name: "Side list" }));
    expect(setDue).toHaveBeenCalledWith({ deliverableId: "slot1", dueAt: null });
  });

  test("the week view lays out hours, and dropping on an hour sets it", async () => {
    answer();
    renderInApp(<CalendarView now={NOW} />);
    await userEvent.click(screen.getByRole("button", { name: "Week" }));
    expect(screen.getByRole("button", { name: "Week" })).toHaveAttribute("aria-pressed", "true");
    expect(window.localStorage.getItem("takewon:calendar-view")).toBe("week");
    const chip = screen.getByRole("button", { name: /Episode 12 teaser/ });
    expect(chip.closest("[data-hour]")).toHaveAttribute("data-hour", "2026-11-20T15");
    fireEvent.dragStart(chip);
    const eight = document.querySelector('[data-hour="2026-11-18T08"]')!;
    fireEvent.drop(eight);
    expect(mutationOf(api.storyboards.calendar.movePost)).toHaveBeenCalledWith({
      postId: "post1",
      at: local(18, 8, 30),
    });
  });

  test("clicking a post opens it beside the calendar, where it can be approved, marked posted or queued", async () => {
    answer();
    renderInApp(<CalendarView now={NOW} />);
    expect(screen.getByText(/takewon does not post for you/)).toBeInTheDocument();
    await userEvent.click(within(day(20)).getByRole("button", { name: /Episode 12 teaser/ }));
    const side = screen.getByRole("complementary", { name: "Side list" });
    expect(within(side).getByLabelText("Title")).toHaveValue("Episode 12 teaser");
    const status = within(side).getByRole("radiogroup", { name: "Status" });
    expect(within(status).getByRole("radio", { name: "Planned" })).toBeChecked();
    await userEvent.click(within(status).getByRole("radio", { name: "Approved" }));
    expect(mutationOf(api.storyboards.calendar.updatePost)).toHaveBeenCalledWith({
      postId: "post1",
      status: "approved",
    });
    await userEvent.click(within(status).getByRole("radio", { name: "Posted" }));
    expect(mutationOf(api.storyboards.calendar.updatePost)).toHaveBeenCalledWith({
      postId: "post1",
      status: "posted",
    });
    mutationOf(api.storyboards.calendar.queuePost).mockResolvedValue({ placed: true });
    await userEvent.click(within(side).getByRole("button", { name: "Add To Queue" }));
    expect(mutationOf(api.storyboards.calendar.queuePost)).toHaveBeenCalledWith({
      postId: "post1",
    });
    await userEvent.click(within(side).getByRole("button", { name: "Back" }));
    expect(within(side).getByRole("button", { name: "Not Scheduled" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });

  test("an approved post says so on its day, and What Went Out lists the posted ones", async () => {
    answer({ range: { posts: [post({ status: "approved" })] } });
    answerQuery(api.storyboards.calendar.wentOut, [
      post({
        _id: "post2",
        title: "Episode 11 recap",
        at: local(12, 10),
        status: "posted",
        postedAt: local(12, 10, 5),
        client: { _id: "c1", name: "Salt House" },
      }),
    ]);
    renderInApp(<CalendarView now={NOW} />);
    expect(
      within(day(20)).getByRole("button", { name: /Episode 12 teaser.*approved/ }),
    ).toHaveTextContent("Approved");

    await userEvent.click(screen.getByRole("button", { name: "What Went Out" }));
    const side = screen.getByRole("complementary", { name: "Side list" });
    const list = within(side).getByRole("list", { name: "Posted" });
    expect(list).toHaveTextContent("Episode 11 recap");
    expect(list).toHaveTextContent("Salt House");
    await userEvent.click(within(list).getByRole("button", { name: /Episode 11 recap/ }));
    expect(within(side).getByLabelText("Title")).toHaveValue("Episode 11 recap");
    expect(within(side).getByText(/^Marked posted /)).toBeInTheDocument();
  });

  test("What Went Out says when nothing is marked posted", async () => {
    answer();
    answerQuery(api.storyboards.calendar.wentOut, []);
    renderInApp(<CalendarView now={NOW} />);
    await userEvent.click(screen.getByRole("button", { name: "What Went Out" }));
    expect(screen.getByText(/Nothing marked posted yet/)).toBeInTheDocument();
  });

  test("adds a post to the queue, or at the time of an open slot that was clicked", async () => {
    answer({ range: { openSlots: [{ slotId: "s1", platform: "tiktok", at: local(23, 10) }] } });
    renderInApp(<CalendarView now={NOW} />);
    const add = mutationOf(api.storyboards.calendar.addPost);
    add.mockResolvedValue("post9");
    const side = screen.getByRole("complementary", { name: "Side list" });
    await userEvent.click(within(side).getByRole("button", { name: "Add Post" }));
    await userEvent.type(within(side).getByLabelText("Title"), "Clip 4");
    await userEvent.click(within(side).getByRole("button", { name: "Add Post" }));
    expect(add).toHaveBeenCalledWith({
      organizationId: TEAM.id,
      title: "Clip 4",
      platform: "instagram",
      at: null,
      queue: true,
    });

    await userEvent.click(within(side).getByRole("button", { name: "Back" }));
    await userEvent.click(within(day(23)).getByRole("button", { name: /Open slot for TikTok/ }));
    expect(within(side).getByLabelText("Where")).toHaveTextContent("TikTok");
    expect(within(side).getByLabelText("Pick A Time")).toBeChecked();
    await userEvent.type(within(side).getByLabelText("Title"), "Teaser");
    await userEvent.click(within(side).getByRole("button", { name: "Add Post" }));
    expect(add).toHaveBeenLastCalledWith(
      expect.objectContaining({
        title: "Teaser",
        platform: "tiktok",
        at: local(23, 10),
        queue: false,
      }),
    );
  });

  test("videos are picked from the library, not typed in, and each one becomes a post", async () => {
    answer();
    const file = (id: string, shortId: string, title: string, kind = "video") => ({
      _id: id,
      _creationTime: 1,
      shortId,
      kind,
      source: "upload",
      title,
      tags: id === "v2" ? ["podcast"] : [],
      rating: null,
      duration: 75,
      automationName: null,
      parent: null,
      client: null,
      made: 0,
      searchable: "no",
    });
    answerQuery(api.library.library.list, {
      items: [
        file("v1", "V1", "Episode 1"),
        file("v2", "V2", "Episode 2"),
        file("p1", "P1", "Cover art", "image"),
        file("a1", "A1", "Theme music", "audio"),
      ],
      searchNewFiles: false,
      filled: true,
      canChangeSettings: true,
      tags: [],
      clients: [],
    });
    actionOf(api.library.library.previewLinks).mockImplementation(async (args: unknown) =>
      (args as { itemIds: string[] }).itemIds.map((itemId) => ({
        itemId,
        url: `https://files.test/${itemId}`,
      })),
    );
    renderInApp(<CalendarView now={NOW} />);
    const addMany = mutationOf(api.storyboards.calendar.addPosts);
    addMany.mockResolvedValue(["post8", "post9"]);
    const side = screen.getByRole("complementary", { name: "Side list" });
    await userEvent.click(within(side).getByRole("button", { name: "Add Post" }));
    // Nothing to type a file's ID into any more.
    expect(within(side).queryByLabelText("Library File")).toBeNull();
    await userEvent.click(within(side).getByRole("button", { name: "Choose Videos" }));

    const picker = await screen.findByRole("dialog", { name: "Choose From Your Library" });
    const grid = within(picker).getByRole("list", { name: "Library files" });
    // Videos and pictures can be posted; a sound cannot.
    expect(
      within(grid)
        .getAllByRole("button")
        .map((tile) => tile.getAttribute("aria-label")),
    ).toEqual(["V1 Episode 1", "V2 Episode 2", "P1 Cover art"]);
    await userEvent.click(within(picker).getByRole("button", { name: "Videos" }));
    expect(within(grid).queryByRole("button", { name: "P1 Cover art" })).toBeNull();
    // Search reads tags as well as names.
    await userEvent.type(within(picker).getByLabelText("Search your library"), "podcast");
    expect(within(grid).getAllByRole("button")).toHaveLength(1);
    await userEvent.click(within(grid).getByRole("button", { name: "V2 Episode 2" }));
    await userEvent.clear(within(picker).getByLabelText("Search your library"));
    await userEvent.click(within(grid).getByRole("button", { name: "V1 Episode 1" }));
    expect(within(grid).getByRole("button", { name: "V2 Episode 2" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(within(picker).getByText("2 picked")).toBeInTheDocument();
    await userEvent.click(within(picker).getByRole("button", { name: "Use 2 Files" }));
    expect(screen.queryByRole("dialog")).toBeNull();

    // The picked ones show in the order picked, and one can be taken out again.
    const picked = within(side).getByRole("list", { name: "Picked files" });
    expect(
      within(picked)
        .getAllByRole("listitem")
        .map((row) => row.textContent),
    ).toEqual(["Episode 2V2", "Episode 1V1"]);
    await userEvent.click(within(side).getByRole("button", { name: "Change Videos" }));
    const again = await screen.findByRole("dialog", { name: "Choose From Your Library" });
    await userEvent.click(within(again).getByRole("button", { name: "P1 Cover art" }));
    await userEvent.click(within(again).getByRole("button", { name: "Use 3 Files" }));
    await userEvent.click(within(side).getByRole("button", { name: "Take out P1" }));

    await userEvent.click(within(side).getByRole("button", { name: "Add 2 Posts" }));
    expect(addMany).toHaveBeenCalledWith({
      organizationId: TEAM.id,
      platform: "instagram",
      at: null,
      queue: true,
      itemIds: ["v2", "v1"],
    });
    // Several posts at once go back to the side list rather than opening one of them.
    expect(await within(side).findByRole("button", { name: "Add Post" })).toBeInTheDocument();
  });

  test("a scheduled run opens its automation", async () => {
    answer({ range: { runs: [{ automationId: "a1", name: "Morning digest", at: local(21, 8) }] } });
    renderInApp(<CalendarView now={NOW} />);
    await userEvent.click(within(day(21)).getByRole("button", { name: /Morning digest/ }));
    expect(pushed).toHaveBeenCalledWith("/automations/a1");
  });

  test("usage rights show on their last day, marked when within a week, and open the creator", async () => {
    const rights = (over: Record<string, unknown>) => ({
      _id: "deal1",
      endsOn: "2026-11-24",
      usage: "paid",
      creator: { _id: "cr1", name: "Mia Chen" },
      client: { _id: "c1", name: "Salt House" },
      ...over,
    });
    answer({
      range: {
        rights: [
          rights({}),
          rights({ _id: "deal2", endsOn: "2026-12-04", client: null, usage: "organic" }),
        ],
      },
    });
    renderInApp(<CalendarView now={NOW} />);
    const soon = within(day(24)).getByRole("button", {
      name: "Usage rights end for Mia Chen, for Salt House, paid ads",
    });
    expect(soon).toHaveTextContent("Rights end: Mia Chen");
    expect(soon).toHaveTextContent("Salt House");
    expect(soon).toHaveClass("bg-rose-50");
    const later = document
      .querySelector('[data-day="2026-12-04"]')!
      .querySelector<HTMLElement>('[data-entry="rights"]')!;
    expect(later).toHaveTextContent("Organic posts");
    expect(later).not.toHaveClass("bg-rose-50");
    await userEvent.click(soon);
    expect(pushed).toHaveBeenCalledWith("/creators/cr1");
  });

  test("repeating slots are listed and added in the viewer's own time zone", async () => {
    answer({
      slots: [
        {
          _id: "s1",
          weekday: 1,
          time: "10:00",
          timeZone: "America/Los_Angeles",
          platform: "instagram",
          client: null,
        },
      ],
    });
    renderInApp(<CalendarView now={NOW} />);
    const side = screen.getByRole("complementary", { name: "Side list" });
    await userEvent.click(within(side).getByRole("button", { name: "Repeating Slots" }));
    expect(within(side).getByText("Mondays at 10:00")).toBeInTheDocument();
    const add = mutationOf(api.storyboards.calendar.addSlot);
    add.mockResolvedValue({ slotId: "s2", placed: 0 });
    await pick(userEvent, within(side).getByLabelText("Day"), "Friday");
    await pick(userEvent, within(side).getByLabelText("Where"), "YouTube");
    await userEvent.click(within(side).getByRole("button", { name: "Add Slot" }));
    expect(add).toHaveBeenCalledWith({
      organizationId: TEAM.id,
      weekday: 5,
      time: "10:00",
      timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      platform: "youtube",
    });
    await userEvent.click(within(side).getByRole("button", { name: "Remove Mondays at 10:00" }));
    expect(mutationOf(api.storyboards.calendar.removeSlot)).toHaveBeenCalledWith({ slotId: "s1" });
  });

  test("a project slot's due date is set and cleared from its panel", async () => {
    answer();
    renderInApp(<CalendarView now={NOW} />);
    await userEvent.click(within(day(24)).getByRole("button", { name: /Short 1/ }));
    const side = screen.getByRole("complementary", { name: "Side list" });
    expect(within(side).getByRole("link", { name: "Episode 12" })).toHaveAttribute(
      "href",
      "/projects/p1",
    );
    await userEvent.click(within(side).getByLabelText("Due"));
    await userEvent.click(
      within(screen.getByRole("dialog")).getByRole("button", { name: /November 28th, 2026/ }),
    );
    expect(mutationOf(api.storyboards.calendar.setDue)).toHaveBeenCalledWith({
      deliverableId: "slot1",
      dueAt: local(28, 17),
    });
    await userEvent.click(within(side).getByRole("button", { name: "Clear Due Date" }));
    expect(mutationOf(api.storyboards.calendar.setDue)).toHaveBeenLastCalledWith({
      deliverableId: "slot1",
      dueAt: null,
    });
  });
});

describe("the Calendar on a phone", () => {
  beforeEach(() => windowWidth(375));
  afterEach(() => vi.unstubAllGlobals());

  test("a month is day numbers with dots, and the picked day's things listed under it", async () => {
    answer();
    renderInApp(<CalendarView now={NOW} />);
    const month = document.querySelector<HTMLElement>("[data-phone-month]")!;
    expect(month).toBeInTheDocument();
    // Today is picked to begin with, and has nothing planned.
    const today = within(month).getByRole("button", { name: /Thursday, November 19, 2026/ });
    expect(today).toHaveAttribute("aria-pressed", "true");
    expect(within(month).getByText("Nothing on this day.")).toBeInTheDocument();

    // A day with something on it says so, and lists it once picked.
    const friday = within(month).getByRole("button", {
      name: /Friday, November 20, 2026, 1 planned/,
    });
    await userEvent.click(friday);
    expect(friday).toHaveAttribute("aria-pressed", "true");
    expect(
      within(month).getByRole("button", { name: /Episode 12 teaser, Instagram at/ }),
    ).toBeInTheDocument();
  });

  test("a week is the seven days one under another", async () => {
    answer();
    renderInApp(<CalendarView now={NOW} />);
    await userEvent.click(screen.getByRole("button", { name: "Week" }));
    const week = document.querySelector<HTMLElement>("[data-phone-week]")!;
    expect(within(week).getAllByRole("region")).toHaveLength(7);
    expect(within(week).getByText(/Thursday, November 19, 2026 · Today/)).toBeInTheDocument();
  });
});
