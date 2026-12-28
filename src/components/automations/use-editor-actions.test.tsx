import { act, renderHook } from "@testing-library/react";
import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import type { AutomationDraft } from "@takewon/automation-core";
import { afterEach, describe, expect, test, vi } from "vitest";

vi.mock("convex/react", async () => (await import("@/test/convex")).convexReact);
vi.mock("sonner", async () => (await import("@/test/convex")).sonner);
vi.mock("next/navigation", async () => (await import("@/test/convex")).nextNavigation);

import { mutationOf, pushed, resetConvex, toastError, toastWarning } from "@/test/convex";

import type { Loaded } from "./use-automation-editor";
import { AUTOSAVE_AFTER_MS } from "./use-autosave";
import { useEditorActions } from "./use-editor-actions";

const automationId = "auto_1" as Id<"automations">;
const draft = {
  name: "Clips",
  trigger: { kind: "upload" },
  nodes: [],
  edges: [],
} as unknown as AutomationDraft;

function renderActions(overrides: Partial<Parameters<typeof useEditorActions>[0]> = {}) {
  const props = {
    automation: { _id: automationId, enabled: false } as Loaded,
    draft,
    dirty: true,
    hasDraft: false,
    savedJson: "{}",
    setSavedJson: vi.fn(),
    show: vi.fn(),
    several: false,
    triggers: { trigger: draft.trigger },
    ...overrides,
  };
  return { props, hook: renderHook(() => useEditorActions(props)) };
}

afterEach(() => {
  resetConvex();
  vi.useRealTimers();
});

const saved = () => mutationOf(api.automations.automations.save);

describe("saving by itself", () => {
  test("saves a moment after a change, without a toast, and says so", async () => {
    vi.useFakeTimers();
    saved().mockResolvedValue({ draft: false, enabled: false });
    const { props, hook } = renderActions();
    expect(hook.result.current.status).toBe("saving");
    expect(saved()).not.toHaveBeenCalled();
    await act(() => vi.advanceTimersByTimeAsync(AUTOSAVE_AFTER_MS));
    expect(saved()).toHaveBeenCalledWith(expect.objectContaining({ automationId, name: "Clips" }));
    expect(props.setSavedJson).toHaveBeenCalled();
    expect(toastWarning).not.toHaveBeenCalled();
  });

  test("waits for the changes to stop, then saves once", async () => {
    vi.useFakeTimers();
    saved().mockResolvedValue({ draft: false, enabled: false });
    const { props, hook } = renderActions();
    for (const name of ["Cl", "Cli", "Clips 2"]) {
      await act(() => vi.advanceTimersByTimeAsync(AUTOSAVE_AFTER_MS / 2));
      props.draft = { ...draft, name };
      hook.rerender();
    }
    await act(() => vi.advanceTimersByTimeAsync(AUTOSAVE_AFTER_MS));
    expect(saved()).toHaveBeenCalledTimes(1);
    expect(saved()).toHaveBeenCalledWith(expect.objectContaining({ name: "Clips 2" }));
  });

  test("does nothing when there is nothing new", async () => {
    vi.useFakeTimers();
    const { hook } = renderActions({ dirty: false });
    await act(() => vi.advanceTimersByTimeAsync(AUTOSAVE_AFTER_MS * 3));
    expect(saved()).not.toHaveBeenCalled();
    expect(hook.result.current.status).toBe("saved");
    expect(renderActions({ dirty: false, hasDraft: true }).hook.result.current.status).toBe(
      "draft-saved",
    );
  });

  test("a failed save says so, and Try again saves", async () => {
    vi.useFakeTimers();
    saved().mockRejectedValueOnce(new Error("offline"));
    const { hook } = renderActions();
    await act(() => vi.advanceTimersByTimeAsync(AUTOSAVE_AFTER_MS));
    expect(toastError).toHaveBeenCalledOnce();
    expect(hook.result.current.status).toBe("failed");
    saved().mockResolvedValue({ draft: false, enabled: false });
    await act(async () => hook.result.current.onSaveNow());
    expect(saved()).toHaveBeenCalledTimes(2);
  });

  test("says a link that cannot run once, not on every save", async () => {
    vi.useFakeTimers();
    saved().mockResolvedValue({ draft: true, enabled: true, links: "It starts itself." });
    const { props, hook } = renderActions();
    await act(() => vi.advanceTimersByTimeAsync(AUTOSAVE_AFTER_MS));
    props.draft = { ...draft, name: "Clips again" };
    hook.rerender();
    await act(() => vi.advanceTimersByTimeAsync(AUTOSAVE_AFTER_MS));
    expect(saved()).toHaveBeenCalledTimes(2);
    expect(toastWarning).toHaveBeenCalledOnce();
    expect(toastWarning).toHaveBeenCalledWith("Draft saved, but it cannot run yet", {
      description: "It starts itself.",
    });
  });

  test("leaving the editor saves what is left", () => {
    saved().mockResolvedValue({ draft: false, enabled: false });
    const { hook } = renderActions();
    hook.unmount();
    expect(saved()).toHaveBeenCalledOnce();
  });
});

describe("the editor's actions", () => {
  test("a failed save says why and does not run", async () => {
    mutationOf(api.automations.automations.save).mockRejectedValue(new Error("offline"));
    const { hook } = renderActions();
    await act(() => hook.result.current.onRun());
    expect(toastError).toHaveBeenCalled();
    expect(mutationOf(api.automations.automations.runNow)).not.toHaveBeenCalled();
  });

  test("Run now saves first, then opens the run", async () => {
    mutationOf(api.automations.automations.save).mockResolvedValue({
      draft: false,
      enabled: false,
    });
    mutationOf(api.automations.automations.runNow).mockResolvedValue("run_1");
    const { hook } = renderActions();
    await act(() => hook.result.current.onRun("https://example.com/a.mp4"));
    expect(mutationOf(api.automations.automations.runNow)).toHaveBeenCalledWith({
      automationId,
      fileUrl: "https://example.com/a.mp4",
    });
    expect(pushed).toHaveBeenCalledWith(`/automations/${automationId}/runs/run_1`, {
      transitionTypes: ["nav-forward"],
    });
  });

  test("Discard goes back to what was saved, then drops the draft", async () => {
    const saved = { ...draft, name: "Saved name" };
    const { props, hook } = renderActions({ savedJson: JSON.stringify(saved) });
    await act(() => hook.result.current.onDiscard());
    expect(props.show).toHaveBeenCalledWith(saved);
    expect(mutationOf(api.automations.automations.discardDraft)).toHaveBeenCalledWith({
      automationId,
    });
  });

  test("starts by itself on a dropped file only when on, saved and started by uploads", () => {
    const on = { _id: automationId, enabled: true } as Loaded;
    expect(renderActions({ automation: on, dirty: false }).hook.result.current.startsOnUpload).toBe(
      true,
    );
    expect(renderActions({ automation: on, dirty: true }).hook.result.current.startsOnUpload).toBe(
      false,
    );
  });

  test("asks which trigger to run only when there are several", () => {
    expect(renderActions().hook.result.current.runChoice).toEqual({});
    const several = renderActions({
      several: true,
      triggers: { trigger: draft.trigger, moreTriggers: [] },
    }).hook.result.current.runChoice;
    expect(several).toHaveProperty("triggers");
  });
});
