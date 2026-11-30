import { api } from "@convex/_generated/api";
import { BUILTIN_ENTRIES, builtinEntry, type StyleEntry } from "@takewon/style-library";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, test } from "vitest";

import { navMain } from "@/components/app-shell/app-sidebar";
import { answerQuery, place, replaced } from "@/test/convex";
import { renderInApp, TEAM } from "@/test/render";

import { EffectView } from "./effect-view";
import { EffectsView } from "./effects-view";

const acmeTag: StyleEntry = {
  ...builtinEntry("builtin:piece/stat")!,
  id: "saved:e1",
  name: "Acme Price Tag",
  summary: "A price in Acme's tag.",
  tags: ["price"],
  owner: { level: "client", organizationId: TEAM.id, clientId: "k1" },
};
const draft: StyleEntry = {
  ...acmeTag,
  id: "saved:e2",
  name: "Neon Arrow",
  summary: "A glowing arrow.",
  status: "draft",
  owner: { level: "profile", organizationId: TEAM.id, userId: "u1" },
};

function library(extra: StyleEntry[] = []) {
  answerQuery(api.styleLibrary.list, {
    entries: [...BUILTIN_ENTRIES, ...extra],
    clients: { k1: "Acme" },
  });
}

const cards = () =>
  within(screen.getByRole("list"))
    .getAllByRole("listitem")
    .map((item) => item.dataset.entry);

describe("the Effects page", () => {
  test("is in the menu, after Library", () => {
    const titles = navMain.map((item) => item.title);
    expect(titles.indexOf("Effects")).toBe(titles.indexOf("Library") + 1);
  });

  test("opens on the motion graphics, with a count on each tab", () => {
    library();
    renderInApp(<EffectsView />);
    expect(screen.getByRole("heading", { name: "Effects" })).toBeVisible();
    const pieces = BUILTIN_ENTRIES.filter((entry) => entry.kind === "piece");
    expect(cards()).toEqual(pieces.map((entry) => entry.id));
    expect(
      screen.getByRole("tab", {
        name: new RegExp(
          `Sounds\\s*${BUILTIN_ENTRIES.filter((entry) => entry.kind === "sound").length}`,
        ),
      }),
    ).toBeVisible();
    expect(screen.getByRole("link", { name: /Stat Card/ })).toHaveAttribute(
      "href",
      "/effects/view?id=builtin%3Apiece%2Fstat",
    );
  });

  test("keeps the open tab in the address", async () => {
    library();
    renderInApp(<EffectsView />);
    await userEvent.click(screen.getByRole("tab", { name: /Sounds/ }));
    expect(replaced).toHaveBeenCalledWith("/review?tab=sounds", { scroll: false });
  });

  test("shows the tab from the address", () => {
    place.search = "tab=styles";
    library();
    renderInApp(<EffectsView />);
    expect(cards()).toContain("builtin:motion_preset/bold-hook");
  });

  test("searches by name, use or tag, best match first", async () => {
    library();
    renderInApp(<EffectsView />);
    await userEvent.type(screen.getByRole("textbox", { name: "Search effects" }), "numbers");
    expect(cards()[0]).toBe("builtin:piece/stat");
    await userEvent.type(screen.getByRole("textbox", { name: "Search effects" }), " zzz");
    expect(
      screen.getByText("Nothing here matches. Try other words, or show everyone's."),
    ).toBeVisible();
  });

  test("shows saved entries with whose they are, and drafts waiting for approval", async () => {
    library([acmeTag, draft]);
    renderInApp(<EffectsView />);
    const acme = screen.getByRole("link", { name: /Acme Price Tag/ });
    expect(within(acme).getByText("Acme")).toBeVisible();
    expect(
      within(screen.getByRole("link", { name: /Neon Arrow/ })).getByText("Waiting for approval"),
    ).toBeVisible();

    await userEvent.click(screen.getByRole("radio", { name: "Team" }));
    expect(cards()).toEqual(["saved:e1"]);
    await userEvent.click(screen.getByRole("radio", { name: "Mine" }));
    expect(cards()).toEqual(["saved:e2"]);
  });

  test("says what an empty tab is for", async () => {
    place.search = "tab=edit-styles";
    answerQuery(api.styleLibrary.list, { entries: [], clients: {} });
    renderInApp(<EffectsView />);
    expect(screen.getByText(/No edit styles yet/)).toBeVisible();
  });

  test("lists Takewon's twelve edit styles on their tab", () => {
    place.search = "tab=edit-styles";
    library();
    renderInApp(<EffectsView />);
    expect(cards()).toHaveLength(12);
    expect(cards()).toContain("builtin:edit_style/boardroom");
  });
});

describe("an effect's own page", () => {
  test("says what it does, when to use it, and how it shows", () => {
    place.search = "id=builtin%3Apiece%2Fbig_text";
    answerQuery(api.styleLibrary.get, (args: Record<string, unknown>) =>
      builtinEntry(String(args.id)),
    );
    library();
    renderInApp(<EffectView />);
    expect(screen.getByRole("heading", { name: "Big Words" })).toBeVisible();
    expect(screen.getByText("Motion graphic · Takewon")).toBeVisible();
    expect(screen.getByText(/It sits at the top for about 3 seconds\./)).toBeVisible();
    expect(screen.getByText(/It needs the speaker cut out from the background\./)).toBeVisible();
    expect(screen.getByText("builtin:piece/big_text")).toBeVisible();
  });

  test("says the audiogram fills the whole frame", () => {
    place.search = "id=builtin%3Apiece%2Faudiogram";
    answerQuery(api.styleLibrary.get, (args: Record<string, unknown>) =>
      builtinEntry(String(args.id)),
    );
    library();
    renderInApp(<EffectView />);
    expect(screen.getByRole("heading", { name: "Audiogram" })).toBeVisible();
    expect(screen.getByText(/It fills the whole frame\./)).toBeVisible();
  });

  test("lists the pieces a motion style uses, each linking to its page", () => {
    place.search = "id=builtin%3Amotion_preset%2Fbold-hook";
    answerQuery(api.styleLibrary.get, (args: Record<string, unknown>) =>
      builtinEntry(String(args.id)),
    );
    library();
    renderInApp(<EffectView />);
    expect(screen.getByRole("link", { name: "Stat Card" })).toHaveAttribute(
      "href",
      "/effects/view?id=builtin%3Apiece%2Fstat",
    );
  });

  test("says what an edit style does to each part of the edit", () => {
    place.search = "id=builtin%3Aedit_style%2Fboardroom";
    answerQuery(api.styleLibrary.get, (args: Record<string, unknown>) =>
      builtinEntry(String(args.id)),
    );
    library();
    renderInApp(<EffectView />);
    expect(screen.getByRole("heading", { name: "Boardroom" })).toBeVisible();
    expect(screen.getByText("Edit style · Takewon")).toBeVisible();
    expect(screen.getByText("Captions: Clean.")).toBeVisible();
    expect(screen.getByText(/Use it with the Edit In A Style step/)).toBeVisible();
  });

  test("says so when the team has no such effect", () => {
    place.search = "id=saved%3Agone";
    answerQuery(api.styleLibrary.get, null);
    library();
    renderInApp(<EffectView />);
    expect(screen.getByText(/isn't in your team's library/)).toBeVisible();
  });
});
