import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("sonner", () => ({ toast }));

import { NONE, useAlertChannel } from "./use-alert-channel";

// Picking the chat channel review activity or alerts go to.

const said = { picked: "Review activity goes to Slack", none: "Review activity stays here" };

afterEach(() => vi.clearAllMocks());

describe("an alert channel", () => {
  test("lists the channels for someone who can edit, and saves the one picked", async () => {
    const list = vi.fn(async () => [{ id: "c1", name: "reviews" }]);
    const save = vi.fn(async () => ({ ok: true as const }));
    const { result } = renderHook(() =>
      useAlertChannel({ canEdit: true, organizationId: "team", list, save, said }),
    );
    await waitFor(() => expect(result.current.channels).toEqual([{ id: "c1", name: "reviews" }]));
    await act(() => result.current.pick("c1"));
    expect(save).toHaveBeenCalledWith({ organizationId: "team", channelId: "c1" });
    expect(toast.success).toHaveBeenCalledWith(said.picked);
    await act(() => result.current.pick(NONE));
    expect(save).toHaveBeenLastCalledWith({ organizationId: "team", channelId: null });
    expect(toast.success).toHaveBeenLastCalledWith(said.none);
  });

  test("a refusal is shown; a failed list says so; a viewer is not asked", async () => {
    const list = vi.fn(async () => null);
    const save = vi.fn(async () => ({ ok: false as const, detail: "Connect Slack first." }));
    const { result } = renderHook(() =>
      useAlertChannel({ canEdit: true, organizationId: "team", list, save, said }),
    );
    await waitFor(() => expect(result.current.channels).toBe("failed"));
    await act(() => result.current.pick("c1"));
    expect(result.current.problem).toBe("Connect Slack first.");

    const quiet = vi.fn(async () => []);
    renderHook(() =>
      useAlertChannel({ canEdit: false, organizationId: "team", list: quiet, save, said }),
    );
    expect(quiet).not.toHaveBeenCalled();
  });
});
