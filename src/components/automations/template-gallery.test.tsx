import { STARTER_CATEGORIES, STARTERS } from "@takewon/automation-core";
import { fireEvent, screen, within } from "@testing-library/react";
import { describe, expect, test, vi } from "vitest";

import { renderInApp } from "@/test/render";

import { TemplateGallery } from "./template-gallery";

const cards = () =>
  screen
    .getAllByRole("button")
    .filter((button) => STARTERS.some((starter) => button.textContent?.includes(starter.name)));

describe("the ready-made automations", () => {
  test("shows every one, sorted into categories, with nothing tucked away", () => {
    renderInApp(<TemplateGallery onCreate={vi.fn()} />);
    for (const category of STARTER_CATEGORIES) {
      expect(screen.getByRole("heading", { name: new RegExp(`^${category.label}`) })).toBeTruthy();
    }
    for (const starter of STARTERS) {
      expect(screen.getAllByText(starter.name, { exact: true }).length).toBeGreaterThan(0);
    }
    expect(screen.getByRole("button", { name: /^All 100$/ })).toBeTruthy();
  });

  test("narrows to one category", () => {
    renderInApp(<TemplateGallery onCreate={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: /^Music \d+$/ }));
    expect(screen.getByRole("button", { name: /^Music/ }).getAttribute("aria-pressed")).toBe(
      "true",
    );
    expect(screen.getAllByRole("heading")).toHaveLength(1);
    expect(screen.getByText("Lyric Video With Highlighted Words")).toBeTruthy();
    expect(screen.queryByText("Clips For Social")).toBeNull();
  });

  test("finds one by words in its name or description", () => {
    renderInApp(<TemplateGallery onCreate={vi.fn()} />);
    fireEvent.change(screen.getByLabelText("Find a ready-made automation"), {
      target: { value: "podcast" },
    });
    expect(screen.getByText("Podcast Master And Transcript")).toBeTruthy();
    expect(screen.queryByText("Add a logo")).toBeNull();
    fireEvent.change(screen.getByLabelText("Find a ready-made automation"), {
      target: { value: "zzzz" },
    });
    expect(screen.getByText(/Nothing ready-made matches that/)).toBeTruthy();
    expect(cards()).toHaveLength(0);
  });

  test("names each card by its own ready-made, with what it follows as its description", () => {
    renderInApp(<TemplateGallery onCreate={vi.fn()} />);
    // Ready To Post runs after this one, but only the one card is named by it.
    expect(
      screen.getAllByRole("button", { name: /Vertical And Captioned From A Watched Folder/ }),
    ).toHaveLength(1);
    const readyToPost = screen.getByRole("button", { name: /Ready To Post/ });
    expect(readyToPost.getAttribute("aria-describedby")).toBeTruthy();
    expect(readyToPost).toHaveAccessibleDescription(/^Runs after .*Brand Every Clip/);
  });

  test("previews a template before making it, and makes it only on Use this template", () => {
    const onCreate = vi.fn();
    const onPreview = vi.fn();
    renderInApp(<TemplateGallery onCreate={onCreate} onPreview={onPreview} />);
    const music = screen.getByRole("region", { name: /^Music/ });
    fireEvent.click(within(music).getByText("Music Release Pack"));
    expect(onCreate).not.toHaveBeenCalled();
    expect(onPreview).toHaveBeenLastCalledWith(true);
    // What it does, when it starts and each step, before anything is saved.
    const preview = screen.getByRole("region", { name: "Music Release Pack" });
    const steps = within(preview).getAllByRole("listitem");
    expect(steps[0].textContent).toMatch(/^Starts when/);
    expect(steps.length).toBeGreaterThan(1);
    const name = within(preview).getByLabelText("Name");
    expect(name).toHaveValue("Music Release Pack");
    fireEvent.change(name, { target: { value: "  Single Launch  " } });
    fireEvent.click(within(preview).getByRole("button", { name: "Use this template" }));
    expect(onCreate).toHaveBeenCalledWith(
      STARTERS.find((s) => s.id === "music-release-pack"),
      "Single Launch",
    );
  });

  test("going back from a preview makes nothing and shows the list again", () => {
    const onCreate = vi.fn();
    const onPreview = vi.fn();
    renderInApp(<TemplateGallery onCreate={onCreate} onPreview={onPreview} />);
    fireEvent.click(screen.getAllByRole("button", { name: /Clips For Social/ })[0]);
    fireEvent.click(screen.getByRole("button", { name: "Back to templates" }));
    expect(onCreate).not.toHaveBeenCalled();
    expect(onPreview).toHaveBeenLastCalledWith(false);
    expect(screen.getByLabelText("Find a ready-made automation")).toBeTruthy();
  });

  test("an empty canvas asks for a name first", () => {
    const onCreate = vi.fn();
    renderInApp(<TemplateGallery onCreate={onCreate} />);
    fireEvent.click(screen.getByText("Empty canvas"));
    const create = screen.getByRole("button", { name: "Create" });
    expect(create).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Client Captions" } });
    fireEvent.click(create);
    expect(onCreate).toHaveBeenCalledWith(null, "Client Captions");
  });

  test("lists the follow-the-speaker automations under Clips and shapes", () => {
    renderInApp(<TemplateGallery onCreate={vi.fn()} />);
    const clips = screen.getByRole("region", { name: /^Clips and shapes/ });
    expect(within(clips).getByText("Clips That Follow The Speaker")).toBeTruthy();
    expect(within(clips).getByText("Vertical That Follows The Speaker")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Find a ready-made automation"), {
      target: { value: "speaker" },
    });
    // One list, best match first: "speaker" in the name before "speaker" in the description.
    expect(screen.getByRole("heading", { name: /^Best matches/ })).toBeTruthy();
    const found = cards().map((card) => card.textContent ?? "");
    const named = [
      "Clips That Follow The Speaker",
      "Best Clips That Follow The Speaker",
      "Vertical That Follows The Speaker",
      "Backup When Following The Speaker Fails",
      "Backup When Clips Can't Follow The Speaker",
    ];
    for (const name of named) {
      expect(found.findIndex((text) => text.includes(name))).toBeLessThan(named.length);
    }
    expect(found.at(-1)).toContain("Old Talk To Posts");
  });

  test("finds the main job by any word: podcast clips, best moments, lesson, panel, zoom", () => {
    renderInApp(<TemplateGallery onCreate={vi.fn()} />);
    const search = (value: string) => {
      fireEvent.change(screen.getByLabelText("Find a ready-made automation"), {
        target: { value },
      });
      return cards().map((card) => card.textContent ?? "");
    };
    expect(search("podcast clips")[0]).toMatch(
      /^.*Clips (From The Episode|That Follow The Speaker)/,
    );
    expect(search("best moments")).toEqual(
      expect.arrayContaining([expect.stringContaining("Webinar Highlights")]),
    );
    expect(search("lesson")[0]).toContain("Lesson Chapters");
    expect(search("panel")).toEqual(
      expect.arrayContaining([expect.stringContaining("Webinar Highlights")]),
    );
    expect(search("zoom")[0]).not.toContain("Spotify Canvas");
  });

  test("shows the ones for what the team makes first", () => {
    const pack = STARTERS.find((s) => s.id === "coaching-session-pack")!;
    renderInApp(<TemplateGallery onCreate={vi.fn()} suggested={[pack]} />);
    const headings = screen.getAllByRole("heading").map((heading) => heading.textContent);
    expect(headings[0]).toMatch(/^For what you make/);
    const forYou = screen.getByRole("region", { name: /^For what you make/ });
    expect(within(forYou).getByText("Coaching Session Pack")).toBeTruthy();
  });

  test("opens straight on the preview of a ready-made it is given", () => {
    const pack = STARTERS.find((s) => s.id === "lesson-chapters")!;
    renderInApp(<TemplateGallery onCreate={vi.fn()} initial={pack} />);
    expect(screen.getByRole("region", { name: "Lesson Chapters" })).toBeTruthy();
  });

  test("lists hook variants and length cuts together, for every kind of video", () => {
    renderInApp(<TemplateGallery onCreate={vi.fn()} />);
    const variants = screen.getByRole("region", { name: /^Hooks, lengths and ad variants/ });
    for (const name of [
      "UGC Ad Variants",
      "UGC Ad Variants From Creator Folders",
      "Ad Length Cuts In Every Shape",
      "Teasers In Three Lengths",
      "Opening Line Tests",
      "Hook And Ending Variants",
      "Length Cuts",
      "Opening Lines To Test",
      "Music Under Each Variant",
    ]) {
      expect(within(variants).getByText(name, { exact: true })).toBeTruthy();
    }
    const music = screen.getByRole("region", { name: /^Music/ });
    expect(within(music).getByText("Song Teasers For Reels And Shorts")).toBeTruthy();
    expect(within(music).getByText("Song Teasers", { exact: true })).toBeTruthy();
  });
});
