import { api } from "@convex/_generated/api";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { OptimisticLocalStore } from "convex/browser";
import { beforeEach, describe, expect, test, vi } from "vitest";

import { DEFAULT_APPEARANCE } from "@/lib/appearance";
import { answerQuery, mutationOf, resetConvex, toastError, toastInfo } from "@/test/convex";

import { AppearancePanel, showAtOnce } from "./appearance-panel";

/** The Appearance panel: every choice saves to the person's account at once. */
describe("the Appearance panel", () => {
  beforeEach(() => {
    resetConvex();
    answerQuery(api.team.profiles.appearance, { ...DEFAULT_APPEARANCE, color: "indigo" });
  });

  test("shows the person's look, with the theme color named", () => {
    render(<AppearancePanel onClose={() => {}} />);
    expect(screen.getByRole("radio", { name: "Indigo" })).toBeChecked();
    expect(screen.getByRole("heading", { name: /Theme Color\s*Indigo/ })).toBeVisible();
    expect(screen.getByRole("radiogroup", { name: "Scale" })).toBeVisible();
    expect(screen.getByRole("radio", { name: "Card" })).toBeChecked();
    const corners = screen.getByRole("radiogroup", { name: "Corners" });
    expect(within(corners).getByRole("radio", { name: "Default" })).toBeChecked();
  });

  test("picking a color or a corner saves just that", async () => {
    const save = mutationOf(api.team.profiles.setAppearance);
    render(<AppearancePanel onClose={() => {}} />);
    await userEvent.click(screen.getByRole("radio", { name: "Dark" }));
    expect(save).toHaveBeenLastCalledWith({ mode: "dark" });
    await userEvent.click(screen.getByRole("radio", { name: "Rose" }));
    expect(save).toHaveBeenLastCalledWith({ color: "rose" });
    await userEvent.click(screen.getByRole("radio", { name: "Extra Large" }));
    expect(save).toHaveBeenLastCalledWith({ radius: "xl" });
    await userEvent.click(screen.getByRole("radio", { name: "Floating" }));
    expect(save).toHaveBeenLastCalledWith({ sidebar: "floating" });
  });

  test("Reset brings back the app's own look, and Undo brings the look back", async () => {
    const save = mutationOf(api.team.profiles.setAppearance);
    render(<AppearancePanel onClose={() => {}} />);
    await userEvent.click(screen.getByRole("button", { name: "Reset" }));
    expect(save).toHaveBeenLastCalledWith({ reset: true });
    const [message, { action }] = toastInfo.mock.lastCall as [
      string,
      { action: { label: string; onClick: () => void } },
    ];
    expect(message).toBe("Look reset");
    action.onClick();
    expect(save).toHaveBeenLastCalledWith({ ...DEFAULT_APPEARANCE, color: "indigo" });
  });

  test("Reset is off while the look is the app's own", () => {
    answerQuery(api.team.profiles.appearance, DEFAULT_APPEARANCE);
    render(<AppearancePanel onClose={() => {}} />);
    expect(screen.getByRole("button", { name: "Reset" })).toBeDisabled();
  });

  test("Random keeps light or dark", async () => {
    answerQuery(api.team.profiles.appearance, { ...DEFAULT_APPEARANCE, mode: "dark" });
    const save = mutationOf(api.team.profiles.setAppearance);
    render(<AppearancePanel onClose={() => {}} />);
    await userEvent.click(screen.getByRole("button", { name: "Random" }));
    expect(save.mock.lastCall?.[0]).toMatchObject({ mode: "dark" });
  });

  test("a look that doesn't save says so", async () => {
    mutationOf(api.team.profiles.setAppearance).mockRejectedValueOnce(new Error("offline"));
    render(<AppearancePanel onClose={() => {}} />);
    await userEvent.click(screen.getByRole("radio", { name: "Rose" }));
    await vi.waitFor(() => expect(toastError).toHaveBeenCalled());
  });

  test("it takes the keyboard when it opens, and Escape or the close button closes it", async () => {
    const onClose = vi.fn();
    render(<AppearancePanel onClose={onClose} />);
    expect(screen.getByRole("heading", { name: "Appearance" })).toHaveFocus();
    await userEvent.keyboard("{Escape}");
    expect(onClose).toHaveBeenCalledTimes(1);
    await userEvent.click(screen.getByRole("button", { name: "Close Appearance" }));
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});

describe("showing a change before the account answers", () => {
  function storeWith(look: unknown) {
    const set = vi.fn();
    const store = { getQuery: () => look, setQuery: set } as unknown as OptimisticLocalStore;
    return { store, set };
  }

  test("a change goes over the look shown", () => {
    const { store, set } = storeWith({ ...DEFAULT_APPEARANCE, color: "indigo" });
    showAtOnce(store, { radius: "xl" });
    expect(set).toHaveBeenCalledWith(
      api.team.profiles.appearance,
      {},
      {
        ...DEFAULT_APPEARANCE,
        color: "indigo",
        radius: "xl",
      },
    );
  });

  test("Reset shows the app's own look", () => {
    const { store, set } = storeWith({ ...DEFAULT_APPEARANCE, color: "indigo" });
    showAtOnce(store, { reset: true });
    expect(set).toHaveBeenCalledWith(api.team.profiles.appearance, {}, DEFAULT_APPEARANCE);
  });

  test("nothing is guessed while the look has not loaded", () => {
    const { store, set } = storeWith(undefined);
    showAtOnce(store, { radius: "xl" });
    expect(set).not.toHaveBeenCalled();
  });
});
