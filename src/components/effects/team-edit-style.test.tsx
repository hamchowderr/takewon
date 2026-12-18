import { api } from "@convex/_generated/api";
import { BUILTIN_ENTRIES, builtinEntry } from "@takewon/style-library";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, test } from "vitest";

import { answerQuery, mutationOf, place } from "@/test/convex";
import { renderInApp, TEAM } from "@/test/render";

import { EffectView } from "./effect-view";
import { EffectsView } from "./effects-view";

const KEYNOTE = "builtin:edit_style/keynote";

function library(style: { id: string; name: string; strength: string } | null, canEdit = true) {
  answerQuery(api.style.styleLibrary.list, { entries: BUILTIN_ENTRIES, clients: {} });
  answerQuery(api.style.editStyleDefault.get, { style, canEdit });
}

describe("the team's default edit style", () => {
  test("is picked at the top of the Edit Styles tab and marked on its card", async () => {
    const user = userEvent.setup();
    place.search = "tab=edit-styles";
    library({ id: KEYNOTE, name: "Keynote", strength: "normal" });
    renderInApp(<EffectsView />);

    const bar = screen.getByRole("region", { name: "Your team's default" });
    expect(bar).toHaveTextContent("picks no style uses Keynote, Normal.");
    const keynote = document.querySelector(`[data-entry="${KEYNOTE}"]`)!;
    expect(keynote).toHaveTextContent("Your team's default");

    await user.click(within(bar).getByRole("combobox", { name: "Default style" }));
    await user.click(screen.getByRole("option", { name: "Boardroom" }));
    expect(mutationOf(api.style.editStyleDefault.set)).toHaveBeenLastCalledWith({
      organizationId: TEAM.id,
      style: "builtin:edit_style/boardroom",
      strength: "normal",
    });

    await user.click(within(bar).getByRole("radio", { name: "Strong" }));
    expect(mutationOf(api.style.editStyleDefault.set)).toHaveBeenLastCalledWith({
      organizationId: TEAM.id,
      style: KEYNOTE,
      strength: "strong",
    });
  });

  test("can be cleared, and only says what it is to someone who cannot change it", async () => {
    const user = userEvent.setup();
    place.search = "tab=edit-styles";
    library({ id: KEYNOTE, name: "Keynote", strength: "light" });
    const { unmount } = renderInApp(<EffectsView />);
    await user.click(screen.getByRole("combobox", { name: "Default style" }));
    await user.click(screen.getByRole("option", { name: "No default" }));
    expect(mutationOf(api.style.editStyleDefault.set)).toHaveBeenLastCalledWith({
      organizationId: TEAM.id,
      style: null,
      strength: "light",
    });
    unmount();

    library({ id: KEYNOTE, name: "Keynote", strength: "light" }, false);
    renderInApp(<EffectsView />);
    const bar = screen.getByRole("region", { name: "Your team's default" });
    expect(bar).toHaveTextContent("Keynote, Light. Owners and admins can change it.");
    expect(within(bar).queryByRole("combobox")).toBeNull();
  });

  test("an edit style's page makes it the default, or says it is", async () => {
    const user = userEvent.setup();
    place.search = `id=${encodeURIComponent("builtin:edit_style/boardroom")}`;
    answerQuery(api.style.styleLibrary.get, (args: Record<string, unknown>) =>
      builtinEntry(String(args.id)),
    );
    library({ id: KEYNOTE, name: "Keynote", strength: "normal" });
    const { unmount } = renderInApp(<EffectView />);
    await user.click(screen.getByRole("button", { name: "Make it the team's default" }));
    expect(mutationOf(api.style.editStyleDefault.set)).toHaveBeenLastCalledWith({
      organizationId: TEAM.id,
      style: "builtin:edit_style/boardroom",
      strength: "normal",
    });
    unmount();

    library({ id: "builtin:edit_style/boardroom", name: "Boardroom", strength: "strong" });
    renderInApp(<EffectView />);
    expect(screen.getByText(/Your team's default, Strong\./)).toBeVisible();
    expect(screen.queryByRole("button", { name: "Make it the team's default" })).toBeNull();
  });
});
