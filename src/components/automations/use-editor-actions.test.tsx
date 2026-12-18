import { act, renderHook } from "@testing-library/react";
import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import type { AutomationDraft } from "@takewon/automation-core";
import { afterEach, describe, expect, test, vi } from "vitest";

vi.mock("convex/react", async () => (await import("@/test/convex")).convexReact);
vi.mock("sonner", async () => (await import("@/test/convex")).sonner);
vi.mock("next/navigation", async () => (await import("@/test/convex")).nextNavigation);

import { mutationOf, pushed, resetConvex, toastError, toastSuccess } from "@/test/convex";

import type { Loaded } from "./use-automation-editor";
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

afterEach(resetConvex);

describe("the editor's actions", () => {
  test("Save keeps the canvas and says so", async () => {
    mutationOf(api.automations.automations.save).mockResolvedValue({
      draft: false,
      enabled: false,
    });
    const { props, hook } = renderActions();
    await act(() => hook.result.current.onSave());
    expect(mutationOf(api.automations.automations.save)).toHaveBeenCalledWith(
      expect.objectContaining({ automationId, name: "Clips" }),
    );
    expect(props.setSavedJson).toHaveBeenCalled();
    expect(toastSuccess).toHaveBeenCalledWith("Saved");
    expect(hook.result.current.busy).toBe(false);
  });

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
