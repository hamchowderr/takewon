import { api } from "@convex/_generated/api";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, test } from "vitest";

import { answerQuery, mutationOf } from "@/test/convex";
import { pick, renderInApp } from "@/test/render";

import { LibraryItemView } from "./library-item-view";
import {
  ACME,
  CLIP,
  DETAIL,
  item,
  openItemTab,
  openWords,
  setUpLibrary,
} from "./library.test-utils";

/** A library file's page: its runs, what was made from it, its words, client and brief. */

beforeEach(setUpLibrary);

describe("a library file", () => {
  beforeEach(() => {
    answerQuery(api.library.library.get, DETAIL);
    answerQuery(api.automations.automations.list, [{ _id: "a1", name: "Podcast clips" }]);
  });

  test("the automations that ran on it are in a Runs tab with their count", () => {
    answerQuery(api.library.library.runsOnFile, {
      itemId: "i1",
      runs: [
        {
          _id: "run1",
          automationId: "auto1",
          automationName: "Podcast clips",
          status: "done",
          byHand: false,
          followed: false,
          made: 3,
        },
      ],
      suggested: [],
    });
    renderInApp(<LibraryItemView itemId={"i1" as never} />);
    // Details open first, with the actions beside the name, not below the details.
    expect(screen.getByRole("tab", { name: "Details" }).getAttribute("data-state")).toBe("active");
    expect(screen.getByRole("button", { name: "Run an automation" })).toBeTruthy();
    expect(screen.queryByRole("region", { name: "Automations on this file" })).toBeNull();
    openItemTab(/^Runs\s*1$/);
    expect(
      within(screen.getByRole("region", { name: "Automations on this file" })).getByText(
        "Podcast clips",
      ),
    ).toBeTruthy();
  });

  test("a file an automation made has no Runs tab", () => {
    answerQuery(api.library.library.runsOnFile, null);
    renderInApp(<LibraryItemView itemId={"i1" as never} />);
    expect(screen.queryByRole("tab", { name: /^Runs/ })).toBeNull();
  });

  test("shows what was made from it and what was said, and finds a word in it", () => {
    renderInApp(<LibraryItemView itemId={"i1" as never} search="pricing" />);
    // The words open first; what was made from it is a tab with its count.
    expect(screen.getByRole("tab", { name: "Transcript" }).getAttribute("data-state")).toBe(
      "active",
    );
    const said = screen.getByTestId("transcript");
    // Opened from a search: only the moments with the words, the words marked.
    expect(within(said).getAllByRole("button")).toHaveLength(1);
    expect(within(said).getByText("pricing").tagName).toBe("MARK");
    fireEvent.change(screen.getByLabelText("Find in what was said"), { target: { value: "" } });
    expect(within(screen.getByTestId("transcript")).getAllByRole("button")).toHaveLength(2);
    openItemTab(/^Made from this/);
    const made = screen.getByRole("region", { name: "Made from this" });
    expect(within(made).getByText("C1")).toBeTruthy();
  });

  test("shows the thumbnails made from it a version to a row, apart from other files", async () => {
    const thumb = (id: string, shortId: string, platform: string, version: number) =>
      item(id, shortId, `Episode 4 thumbnail ${platform} v${version}`, {
        kind: "image",
        source: "automation",
        parent: { _id: "i1", shortId: "V1", title: "Episode 4" },
        thumbnail: { platform, version },
      });
    answerQuery(api.library.library.get, {
      ...DETAIL,
      children: [
        CLIP,
        thumb("t1", "I1", "YouTube", 1),
        thumb("t2", "I2", "TikTok", 1),
        thumb("t3", "I3", "YouTube", 2),
      ],
    });
    renderInApp(<LibraryItemView itemId={"i1" as never} />);
    expect(screen.getByRole("tab", { name: /^Made from this/ }).textContent).toContain("1");
    openItemTab("Thumbnails");
    const shown = screen.getByRole("region", { name: "Thumbnails" });
    expect(
      within(shown)
        .getAllByRole("heading")
        .map((one) => one.textContent),
    ).toEqual(["Version 1", "Version 2"]);
    expect(
      within(shown).getByRole("link", { name: "Open the TikTok thumbnail, version 1" }),
    ).toHaveAttribute("href", "/library/t2");
    expect(
      await within(shown).findByRole("link", { name: "Download the YouTube thumbnail, version 2" }),
    ).toHaveAttribute("href", "https://r2.example/t3");
    expect(within(shown).queryByText("C1")).toBeNull();
  });

  test("shows the words as SRT or VTT, ready to copy", async () => {
    answerQuery(api.library.library.get, {
      ...DETAIL,
      pieces: [
        {
          start: 0,
          end: 1.6,
          text: "Welcome back everyone.",
          words: [
            { t: "Welcome", s: 0, e: 0.5 },
            { t: "back", s: 0.6, e: 0.9 },
            { t: "everyone.", s: 1, e: 1.6 },
          ],
        },
        { start: 751, end: 754, text: "Let's talk about pricing." },
      ],
    });
    const user = userEvent.setup();
    renderInApp(<LibraryItemView itemId={"i1" as never} />);
    openWords();
    await user.click(screen.getByRole("radio", { name: "SRT" }));
    const srt = screen.getByTestId("subtitle-text");
    expect(srt.textContent).toBe(
      "1\n00:00:00,000 --> 00:00:01,600\nWelcome back everyone.\n\n" +
        "2\n00:12:31,000 --> 00:12:34,000\nLet's talk about pricing.\n",
    );
    // Finding words is for reading the transcript, not the file.
    expect(screen.queryByLabelText("Find in what was said")).toBeNull();
    await user.click(screen.getByRole("radio", { name: "VTT" }));
    expect(screen.getByTestId("subtitle-text").textContent).toMatch(
      /^WEBVTT\n\n00:00:00\.000 --> 00:00:01\.600\nWelcome back everyone\./,
    );
    expect(screen.getByRole("button", { name: "Copy WebVTT" })).toBeTruthy();
    await user.click(screen.getByRole("radio", { name: "Text" }));
    expect(screen.getByTestId("transcript")).toBeTruthy();
  });

  test("downloads the words as SRT, WebVTT or plain text, named after the file", async () => {
    const saved: { name: string; type: string; text: string }[] = [];
    const created = URL.createObjectURL;
    const revoked = URL.revokeObjectURL;
    let last: Blob | null = null;
    URL.createObjectURL = (blob: Blob) => {
      last = blob;
      return "blob:transcript";
    };
    URL.revokeObjectURL = () => {};
    const click = HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click = function (this: HTMLAnchorElement) {
      const blob = last!;
      saved.push({ name: this.download, type: blob.type, text: "" });
    };
    try {
      const user = userEvent.setup();
      renderInApp(<LibraryItemView itemId={"i1" as never} />);
      openWords();
      for (const label of [
        "SRT subtitles (.srt)",
        "WebVTT subtitles (.vtt)",
        "Plain text (.txt)",
      ]) {
        await user.click(screen.getByRole("button", { name: "Download" }));
        await user.click(await screen.findByRole("menuitem", { name: label }));
      }
    } finally {
      URL.createObjectURL = created;
      URL.revokeObjectURL = revoked;
      HTMLAnchorElement.prototype.click = click;
    }
    expect(saved.map((one) => [one.name, one.type])).toEqual([
      ["Episode 4.srt", "application/x-subrip;charset=utf-8"],
      ["Episode 4.vtt", "text/vtt;charset=utf-8"],
      ["Episode 4.txt", "text/plain;charset=utf-8"],
    ]);
  });

  test("no SRT or download until there are words", () => {
    answerQuery(api.library.library.get, { ...DETAIL, searchable: "working", pieces: [] });
    renderInApp(<LibraryItemView itemId={"i1" as never} />);
    openWords();
    expect(screen.queryByRole("radio", { name: "SRT" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Download" })).toBeNull();
    expect(screen.getByText(/The words, SRT and VTT show here when it is done/)).toBeTruthy();
  });

  test("a moment in what was said plays the file from there", async () => {
    renderInApp(<LibraryItemView itemId={"i1" as never} />);
    openWords();
    const player = (await screen.findByTestId("library-player")) as HTMLVideoElement;
    fireEvent.click(within(screen.getByTestId("transcript")).getByText("12:31"));
    expect(player.currentTime).toBe(751);
    expect(player.paused).toBe(false);
  });

  test("says which client a file is for, and changes it", async () => {
    answerQuery(api.team.clients.list, [ACME]);
    answerQuery(api.library.library.get, { ...DETAIL, client: ACME });
    renderInApp(<LibraryItemView itemId={"i1" as never} />);
    openWords();
    openItemTab("Details");
    const picker = screen.getByLabelText("Client");
    expect(picker).toHaveTextContent("Acme Coffee");
    await pick(userEvent.setup(), picker, "Your team");
    await waitFor(() =>
      expect(mutationOf(api.library.library.setClient)).toHaveBeenCalledWith({
        itemId: "i1",
        clientId: null,
      }),
    );
  });

  test("a video's brief is written beside it and saved when the box is left", async () => {
    renderInApp(<LibraryItemView itemId={"i1" as never} />);
    openItemTab("Details");
    const box = screen.getByRole("textbox", { name: "Brief" });
    expect(screen.getByText(/The planning steps follow it/)).toBeTruthy();
    const user = userEvent.setup();
    await user.type(box, "  Fast cuts. Keep the pricing story whole. ");
    fireEvent.blur(box);
    await waitFor(() =>
      expect(mutationOf(api.library.library.setBrief)).toHaveBeenCalledWith({
        itemId: "i1",
        brief: "Fast cuts. Keep the pricing story whole.",
      }),
    );
    expect(await screen.findByText(/^Saved\./)).toBeTruthy();
  });

  test("a clip without its own brief says whose brief it follows", () => {
    answerQuery(api.library.library.get, {
      ...DETAIL,
      ...CLIP,
      details: DETAIL.details,
      brief: "",
      briefFrom: { _id: "i1", shortId: "V1", title: "Episode 4" },
      children: [],
    });
    renderInApp(<LibraryItemView itemId={"i2" as never} />);
    openItemTab("Details");
    const help = screen.getByText(/Follows the brief of/);
    expect(within(help).getByRole("link", { name: "V1 Episode 4" }).getAttribute("href")).toBe(
      "/library/i1",
    );
  });

  test("a picture has no brief", () => {
    answerQuery(api.library.library.get, { ...DETAIL, kind: "image", details: null });
    renderInApp(<LibraryItemView itemId={"i1" as never} />);
    openItemTab("Details");
    expect(screen.queryByRole("textbox", { name: "Brief" })).toBeNull();
  });

  test("no client picker until the team has a client", () => {
    answerQuery(api.team.clients.list, []);
    renderInApp(<LibraryItemView itemId={"i1" as never} />);
    openWords();
    expect(screen.queryByLabelText("Client")).toBeNull();
  });
});
