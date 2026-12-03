import { api } from "@convex/_generated/api";
import { BUILTIN_ENTRIES, builtinEntry, type StyleEntry } from "@takewon/style-library";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, test } from "vitest";

import { navMain } from "@/components/app-shell/app-sidebar";
import { answerQuery, mutationOf, place, replaced, toastError } from "@/test/convex";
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

  test("lists takewon's twelve edit styles on their tab", () => {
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
    expect(screen.getByText("Motion graphic · takewon")).toBeVisible();
    expect(screen.getByText(/It sits at the top for about 3 seconds\./)).toBeVisible();
    expect(screen.getByText(/It needs the speaker cut out from the background\./)).toBeVisible();
    expect(screen.getByText("builtin:piece/big_text")).toBeVisible();
    // Not one narrow column of text: what it is for in a card on the wide side, how it
    // shows and how to use it in a Details card beside it.
    const about = screen.getByRole("region", { name: "About it" });
    const details = screen.getByRole("complementary", { name: "Details" });
    expect(within(about).getByText("When to use it")).toBeVisible();
    expect(within(details).getByText(/It sits at the top/)).toBeVisible();
    expect(within(details).getByText("builtin:piece/big_text")).toBeVisible();
    expect(about.closest("article")!.querySelector("[class*='lg:grid-cols-']")).not.toBeNull();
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
    expect(screen.getByText("Edit style · takewon")).toBeVisible();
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

describe("an effect's preview", () => {
  function open(id: string) {
    place.search = `id=${encodeURIComponent(id)}`;
    answerQuery(api.styleLibrary.get, (args: Record<string, unknown>) =>
      builtinEntry(String(args.id)),
    );
    library();
  }

  test("is drawn on the team's newest video when asked", async () => {
    open("builtin:piece/lower_third");
    answerQuery(api.stylePreviews.latest, null);
    renderInApp(<EffectView />);
    expect(screen.getByText(/Drawn on 6 seconds of your newest video/)).toBeVisible();
    await userEvent.click(screen.getByRole("button", { name: "Preview it on your video" }));
    expect(mutationOf(api.stylePreviews.make)).toHaveBeenCalledWith({
      organizationId: TEAM.id,
      id: "builtin:piece/lower_third",
    });
  });

  test("plays once ready, says what it was drawn on, and can be drawn again", () => {
    open("builtin:piece/lower_third");
    answerQuery(api.stylePreviews.latest, {
      status: "ready",
      videoUrl: "https://files.example/drawn.mp4",
      error: null,
      sourceName: "Talk.mp4",
      version: 1,
      at: 1,
    });
    renderInApp(<EffectView />);
    expect(screen.getByLabelText("Name Lower Third on Talk.mp4")).toHaveAttribute(
      "src",
      "https://files.example/drawn.mp4",
    );
    expect(screen.getByText("On 6 seconds of Talk.mp4.")).toBeVisible();
    expect(screen.getByRole("button", { name: "Preview it again" })).toBeVisible();
  });

  test("shows that it is being drawn, or why it failed", () => {
    open("builtin:piece/keyword");
    answerQuery(api.stylePreviews.latest, {
      status: "working",
      videoUrl: null,
      error: null,
      sourceName: "Talk.mp4",
      version: 1,
      at: 1,
    });
    const { unmount } = renderInApp(<EffectView />);
    expect(screen.getByText("Drawing it on your video")).toBeVisible();
    expect(screen.queryByRole("button", { name: /Preview it/ })).toBeNull();
    unmount();

    answerQuery(api.stylePreviews.latest, {
      status: "failed",
      videoUrl: null,
      error: "The toolkit could not draw the effect: it gave no video back.",
      sourceName: "Talk.mp4",
      version: 1,
      at: 1,
    });
    renderInApp(<EffectView />);
    expect(screen.getByText(/could not draw the effect/)).toBeVisible();
    expect(screen.getByRole("button", { name: "Preview it on your video" })).toBeVisible();
  });

  test("tells the person when it cannot start", async () => {
    open("builtin:sound/pop");
    answerQuery(api.stylePreviews.latest, null);
    mutationOf(api.stylePreviews.make).mockRejectedValueOnce(
      new Error("Upload a video first. Previews are drawn on your own footage."),
    );
    renderInApp(<EffectView />);
    await userEvent.click(screen.getByRole("button", { name: "Preview it on your video" }));
    expect(toastError).toHaveBeenCalled();
  });

  test("is left out for effects that need pictures and kinds with no preview yet", () => {
    for (const id of ["builtin:piece/wall", "builtin:caption_look/highlight"]) {
      open(id);
      answerQuery(api.stylePreviews.latest, null);
      const { unmount } = renderInApp(<EffectView />);
      expect(screen.queryByRole("button", { name: /Preview it/ })).toBeNull();
      unmount();
    }
  });
});

describe("a draft the agent wrote", () => {
  const teamDraft: StyleEntry = {
    ...draft,
    id: "saved:e3",
    name: "Price Tag",
    owner: { level: "team", organizationId: TEAM.id },
  };

  function opened(entry: StyleEntry, canApprove: boolean) {
    place.search = `id=${encodeURIComponent(entry.id)}`;
    answerQuery(api.styleLibrary.get, entry);
    answerQuery(api.styleLibrary.canApprove, canApprove);
    answerQuery(api.stylePreviews.latest, null);
    library([entry]);
    renderInApp(<EffectView />);
    return screen.getByRole("region", { name: "Waiting for approval" });
  }

  test("a team owner or admin approves it for the team", async () => {
    const bar = opened(teamDraft, true);
    expect(bar).toHaveTextContent("approve it for the team");
    await userEvent.click(within(bar).getByRole("button", { name: "Approve" }));
    expect(mutationOf(api.styleLibrary.approve)).toHaveBeenCalledWith({
      organizationId: TEAM.id,
      id: "saved:e3",
    });
  });

  test("anyone else is told who approves it, and can delete it", async () => {
    const bar = opened(teamDraft, false);
    expect(bar).toHaveTextContent("A team owner or admin approves it");
    expect(within(bar).queryByRole("button", { name: "Approve" })).toBeNull();
    await userEvent.click(within(bar).getByRole("button", { name: "Delete" }));
    expect(mutationOf(api.styleLibrary.discard)).toHaveBeenCalledWith({
      organizationId: TEAM.id,
      id: "saved:e3",
    });
  });

  test("a draft just for you is yours to approve", () => {
    const bar = opened(draft, false);
    expect(within(bar).getByRole("button", { name: "Approve" })).toBeVisible();
  });

  test("a drafted edit style is read part by part, since it has no preview yet", () => {
    const bar = opened(
      {
        ...builtinEntry("builtin:edit_style/fireside")!,
        id: "saved:e4",
        name: "Quiet Morning",
        status: "draft",
        owner: { level: "team", organizationId: TEAM.id },
      },
      true,
    );
    expect(bar).toHaveTextContent("Read what it does, then approve it for the team.");
    expect(screen.getByRole("heading", { name: "What it does" })).toBeVisible();
  });
});
