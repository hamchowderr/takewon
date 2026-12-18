import { afterEach, describe, expect, test, vi } from "vitest";
import { whenBackedUp } from "./run";
import { type StackSaved, STEPS } from "./run-api";
import { NOTHING, DOMAIN, MADE, fakeApi, render, $ } from "./run-test-helpers";

afterEach(() => {
  document.body.innerHTML = "";
});

describe("running it on this computer", () => {
  test("a copy running here offers opening, updating and backing up, its settings on asking", async () => {
    const saved: StackSaved = {
      ...NOTHING,
      saved: true,
      addresses: MADE,
      hasAdminKey: true,
      lastBackup: "2026-11-21 0300",
      tunnel: { domain: DOMAIN, name: "studio", tunnel: "t1" },
      usesTunnel: true,
    };
    const { api, ran } = fakeApi({ saved: async () => saved });
    const { root } = await render(api);
    expect($<HTMLElement>(root, ".here").hidden).toBe(false);
    expect($<HTMLFormElement>(root, ".settings").hidden).toBe(true);
    const status = $(root, ".here-status").textContent!;
    expect(status).toContain(`runs here at ${MADE.dashboard}`);
    expect(status).toContain("/Users/me/Documents/Backups");
    expect(status).not.toContain("none yet");

    $<HTMLButtonElement>(root, ".open-here").click();
    expect(api.open).toHaveBeenCalledWith(MADE.dashboard);

    $<HTMLButtonElement>(root, ".back-up").click();
    await vi.waitFor(() =>
      expect($(root, ".backup-result").textContent).toBe(
        "Backed up to /Users/me/Documents/Backups/2026-11-22 0518.",
      ),
    );

    $<HTMLButtonElement>(root, ".change").click();
    await vi.waitFor(() => expect($<HTMLFormElement>(root, ".settings").hidden).toBe(false));

    $<HTMLButtonElement>(root, ".update").click();
    await vi.waitFor(() => expect(api.open).toHaveBeenCalledTimes(2));
    expect(api.save).not.toHaveBeenCalled();
    expect(ran).toEqual(STEPS.map(({ step }) => step));
  });

  test("says why a backup failed", async () => {
    const { api } = fakeApi({
      saved: async () => ({ ...NOTHING, saved: true, addresses: MADE, hasAdminKey: true }),
      backUp: vi.fn(async () => {
        throw "The backup stopped with: Docker isn't running";
      }),
    });
    const { root } = await render(api);
    expect($(root, ".here-status").textContent).toContain("Last backup: none yet.");
    $<HTMLButtonElement>(root, ".back-up").click();
    await vi.waitFor(() =>
      expect($(root, ".backup-result").textContent).toContain("Docker isn't running"),
    );
    expect($(root, ".backup-result").className).toContain("error");
  });

  test("brings a backup back only after saying what it replaces", async () => {
    const backups = ["2026-11-21 0300", "2026-11-20 0300"];
    const saved: StackSaved = {
      ...NOTHING,
      saved: true,
      addresses: MADE,
      hasAdminKey: true,
      lastBackup: backups[0]!,
      backups,
    };
    const { api } = fakeApi({ saved: vi.fn(async () => saved) });
    const { root } = await render(api);
    expect($<HTMLElement>(root, ".restore").hidden).toBe(false);
    const options = [...root.querySelectorAll<HTMLOptionElement>("#restore-from option")];
    expect(options.map((option) => option.value)).toEqual(backups);
    expect(options[1]!.textContent).toBe(whenBackedUp("2026-11-20 0300"));

    $<HTMLSelectElement>(root, "#restore-from").value = "2026-11-20 0300";
    $<HTMLButtonElement>(root, ".restore-ask").click();
    expect(api.restore).not.toHaveBeenCalled();
    expect($<HTMLElement>(root, ".restore-confirm").hidden).toBe(false);
    const what = $(root, ".restore-what").textContent!;
    expect(what).toContain(whenBackedUp("2026-11-20 0300"));
    expect(what).toContain("backed up first");
    expect(what).toContain("Videos in your storage stay as they are");

    $<HTMLButtonElement>(root, ".restore-cancel").click();
    expect($<HTMLElement>(root, ".restore-confirm").hidden).toBe(true);
    expect(api.restore).not.toHaveBeenCalled();

    $<HTMLButtonElement>(root, ".restore-ask").click();
    $<HTMLButtonElement>(root, ".restore-go").click();
    expect($<HTMLButtonElement>(root, ".back-up").disabled).toBe(true);
    await vi.waitFor(() =>
      expect($(root, ".restore-result").textContent).toContain(
        "What was there before is backed up in /Users/me/Documents/Backups/2026-11-22 0600.",
      ),
    );
    expect(api.restore).toHaveBeenCalledWith("2026-11-20 0300");
    expect($<HTMLButtonElement>(root, ".back-up").disabled).toBe(false);
  });

  test("offers nothing to bring back before the first backup, and says why one failed", async () => {
    const none = await render(
      fakeApi({
        saved: async () => ({ ...NOTHING, saved: true, addresses: MADE, hasAdminKey: true }),
      }).api,
    );
    expect($<HTMLElement>(none.root, ".restore").hidden).toBe(true);
    none.root.remove();

    const { api } = fakeApi({
      saved: async () => ({
        ...NOTHING,
        saved: true,
        addresses: MADE,
        hasAdminKey: true,
        backups: ["2026-11-21 0300"],
      }),
      restore: vi.fn(async () => {
        throw "Bringing it back stopped with: no space left on device";
      }),
    });
    const { root } = await render(api);
    $<HTMLButtonElement>(root, ".restore-ask").click();
    $<HTMLButtonElement>(root, ".restore-go").click();
    await vi.waitFor(() =>
      expect($(root, ".restore-result").textContent).toContain("no space left on device"),
    );
    expect($(root, ".restore-result").className).toContain("error");
    expect($<HTMLButtonElement>(root, ".restore-ask").disabled).toBe(false);
  });

  test("shows a backup's time in the person's own time", () => {
    const shown = whenBackedUp("2026-11-22 0518");
    expect(shown).toBe(
      new Date("2026-11-22T05:18:00Z").toLocaleString(undefined, {
        dateStyle: "medium",
        timeStyle: "short",
      }),
    );
    expect(whenBackedUp("odd")).toBe("odd");
  });

  test("goes back to Connect", async () => {
    const { root, back } = await render(fakeApi().api);
    $<HTMLButtonElement>(root, ".back").click();
    expect(back).toHaveBeenCalled();
  });
});
