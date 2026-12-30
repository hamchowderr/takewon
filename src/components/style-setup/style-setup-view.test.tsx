import { api } from "@convex/_generated/api";
import { proposalFromFindings, readSite } from "@takewon/automation-core";
import { fireEvent, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, test } from "vitest";

import { actionOf, answerQuery, mutationOf, toastSuccess } from "@/test/convex";
import { renderInApp, TEAM } from "@/test/render";

import { EXAMPLE_FRAME } from "./style-board";
import { StyleSetupView } from "./style-setup-view";

const SITE = readSite({
  html: '<title>Example Studio</title><link rel="icon" type="image/svg+xml" href="/icon.svg"><a href="https://www.tiktok.com/@examplestudio">TikTok</a>',
  css: [
    ":root{--primary:#e4572e;--ink:#111111;--bg:#ffffff} body{font-family:Lato;color:var(--ink);background:var(--bg)} h1{font-family:Oswald}",
  ],
  url: "https://example.com",
});

function page({ canEdit = true, uploads = [] as unknown[] } = {}) {
  answerQuery(api.team.teamSettings.get, { canEdit, brand: {}, music: [] });
  answerQuery(api.library.storage.listUploads, uploads);
  actionOf(api.library.storage.previewLinks).mockResolvedValue([]);
  renderInApp(<StyleSetupView />);
  return userEvent.setup();
}

describe("the style setup", () => {
  test("reads a website and shows its style on the board", async () => {
    const user = page();
    actionOf(api.style.styleSetup.readWebsite).mockResolvedValue({
      proposal: proposalFromFindings(SITE, "website"),
      logoCandidates: SITE.logoCandidates,
      url: "https://example.com",
    });
    fireEvent.change(screen.getByRole("textbox", { name: "Your website" }), {
      target: { value: "example.com" },
    });
    await user.click(screen.getByRole("button", { name: "Read my website" }));
    expect(actionOf(api.style.styleSetup.readWebsite)).toHaveBeenCalledWith({
      organizationId: TEAM.id,
      url: "example.com",
    });

    const board = await screen.findByLabelText("Colours");
    expect(within(board).getByRole("textbox", { name: "Main colour value" })).toHaveProperty(
      "value",
      "#E4572E",
    );
    expect(within(board).getByText("From your website")).toBeTruthy();
    expect(screen.getByRole("textbox", { name: "Heading font" })).toHaveProperty("value", "Oswald");
    expect(screen.getByRole("textbox", { name: "Body font" })).toHaveProperty("value", "Lato");
    expect(screen.getByLabelText("Title card").textContent).toContain("Example Studio");
    expect(screen.getByText("@examplestudio")).toBeTruthy();
  });

  test("shows the example clip until the team has a video of its own", async () => {
    const user = page();
    actionOf(api.style.styleSetup.readWebsite).mockResolvedValue({
      proposal: proposalFromFindings(SITE, "website"),
      logoCandidates: [],
      url: "https://example.com",
    });
    fireEvent.change(screen.getByRole("textbox", { name: "Your website" }), {
      target: { value: "example.com" },
    });
    await user.click(screen.getByRole("button", { name: "Read my website" }));
    expect(await screen.findByText("An example clip until you upload one")).toBeTruthy();
    const source = document.querySelector("video source[type='video/mp4']");
    expect(source?.getAttribute("src")).toBe(EXAMPLE_FRAME);
  });

  test("saves the board as the team's brand, captions and motion style", async () => {
    const user = page();
    actionOf(api.style.styleSetup.readWebsite).mockResolvedValue({
      proposal: proposalFromFindings(SITE, "website"),
      logoCandidates: SITE.logoCandidates,
      url: "https://example.com",
    });
    fireEvent.change(screen.getByRole("textbox", { name: "Your website" }), {
      target: { value: "example.com" },
    });
    await user.click(screen.getByRole("button", { name: "Read my website" }));
    fireEvent.change(await screen.findByRole("textbox", { name: "Main colour value" }), {
      target: { value: "#5B3DF5" },
    });
    await user.click(screen.getByRole("radio", { name: "One word" }));
    await user.click(screen.getByRole("button", { name: "Use this style" }));
    const saved = mutationOf(api.style.styleSetup.apply).mock.calls[0]?.[0];
    expect(saved).toMatchObject({
      organizationId: TEAM.id,
      brand: {
        logo: "https://example.com/icon.svg",
        color: "#5B3DF5",
        background: "#FFFFFF",
        text: "#111111",
        heading: "Oswald",
        body: "Lato",
      },
      captionStyle: {
        name: "Example Studio brand",
        look: { style: "word_by_word", word_color: "#5B3DF5" },
      },
      motion: { preset: "clean-talking-head", handle: "@examplestudio" },
    });
    expect(toastSuccess).toHaveBeenCalled();
    expect(screen.getByRole("link", { name: "See it in your brand kit" })).toBeTruthy();
  });

  test("reads a pasted guide without the backend", async () => {
    const user = page();
    await user.click(screen.getByRole("radio", { name: "Brand guide" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Your brand guide" }), {
      target: {
        value:
          '---\nname: Takewon\ncolors:\n  primary: "#5b3df5"\n  ink: "#0b0b12"\ntypography:\n  display: { fontFamily: Archivo }\n  body: { fontFamily: Geist }\n---',
      },
    });
    await user.click(screen.getByRole("button", { name: "Read my guide" }));
    expect((await screen.findAllByText("From your guide")).length).toBeGreaterThan(0);
    expect(screen.getByRole("textbox", { name: "Heading font" })).toHaveProperty(
      "value",
      "Archivo",
    );
    expect(actionOf(api.style.styleSetup.readWebsite)).not.toHaveBeenCalled();
  });

  test("moves on to the four questions when a site has no colours or fonts", async () => {
    const user = page();
    const empty = readSite({
      html: "<title>Example Studio</title>",
      css: [],
      url: "https://example.com",
    });
    actionOf(api.style.styleSetup.readWebsite).mockResolvedValue({
      proposal: proposalFromFindings(empty, "website"),
      logoCandidates: [],
      url: "https://example.com",
    });
    fireEvent.change(screen.getByRole("textbox", { name: "Your website" }), {
      target: { value: "example.com" },
    });
    await user.click(screen.getByRole("button", { name: "Read my website" }));
    expect((await screen.findByRole("status")).textContent).toMatch(/Answer four questions/);
    expect(screen.getByRole("form", { name: "Four questions" })).toBeTruthy();
  });

  test("turns the four answers into a board", async () => {
    const user = page();
    await user.click(screen.getByRole("radio", { name: "Four questions" }));
    await user.click(screen.getByRole("radio", { name: /Bold and loud/ }));
    await user.click(screen.getByRole("radio", { name: /^Fast/ }));
    fireEvent.change(screen.getByRole("textbox", { name: "What is your main colour?" }), {
      target: { value: "#E4572E" },
    });
    await user.click(screen.getByRole("button", { name: "Show my style board" }));
    expect(await screen.findByText("Bold Hook, busy")).toBeTruthy();
    expect(screen.getAllByText("From your answers").length).toBeGreaterThan(0);
  });

  test("shows what an answer looks like while it is pointed at, else the last one picked", async () => {
    const user = page();
    await user.click(screen.getByRole("radio", { name: "Four questions" }));
    const example = () => screen.getByRole("figure");
    expect(example().getAttribute("data-example")).toBe("/examples/motion/preset-calm-creator.mp4");

    await user.hover(screen.getByRole("radio", { name: /Bold and loud/ }));
    expect(example().getAttribute("data-example")).toBe("/examples/motion/preset-bold-hook.mp4");
    expect(example().textContent).toBe("Example: Bold Hook");
    await user.unhover(screen.getByRole("radio", { name: /Bold and loud/ }));
    expect(example().getAttribute("data-example")).toBe("/examples/motion/preset-calm-creator.mp4");

    await user.hover(screen.getByRole("radio", { name: /One word at a time/ }));
    expect(example().getAttribute("data-example")).toBe("live");
    expect(example().textContent).toBe("Example: One word at a time in #5B3DF5");

    fireEvent.change(screen.getByRole("textbox", { name: "What is your main colour?" }), {
      target: { value: "#E4572E" },
    });
    await user.unhover(screen.getByRole("radio", { name: /One word at a time/ }));
    expect(example().textContent).toBe("Example: Big words in #E4572E");
  });

  test("starts the four questions from the colours and fonts already in the brand kit", async () => {
    answerQuery(api.style.brandKits.get, {
      name: "UX Podcast",
      own: { colors: { primary: "#1B3A6B", accent: "#FFCC00" }, fonts: { heading: "Oswald" } },
    });
    const user = page();
    await user.click(screen.getByRole("radio", { name: "Four questions" }));
    expect(screen.getByRole("textbox", { name: "What is your main colour?" })).toHaveProperty(
      "value",
      "#1B3A6B",
    );
    await user.click(screen.getByRole("button", { name: "Show my style board" }));
    expect(await screen.findByRole("textbox", { name: "Heading font" })).toHaveProperty(
      "value",
      "Oswald",
    );
    expect(screen.getAllByText("From your brand kit").length).toBeGreaterThan(0);
    expect(screen.getByLabelText("Title card").textContent).toContain("UX Podcast");
  });

  test("won't take a colour it can't use", async () => {
    const user = page();
    await user.click(screen.getByRole("radio", { name: "Four questions" }));
    fireEvent.change(screen.getByRole("textbox", { name: "What is your main colour?" }), {
      target: { value: "orange-ish" },
    });
    expect(screen.getByText(/hex value/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Show my style board" })).toHaveProperty(
      "disabled",
      true,
    );
  });

  test("tells members only owners and admins can change the style", () => {
    page({ canEdit: false });
    expect(screen.getByText(/Only the team's owners and admins/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Read my website" })).toBeNull();
  });
});
