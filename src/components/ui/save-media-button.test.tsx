import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";

import { mediaMatches, touchScreen } from "@/test/media";

import { SaveMediaButton } from "./save-media-button";

/** A finished clip: a download link on a computer, Save to phone through the share sheet on a phone. */
describe("saving a finished clip", () => {
  afterEach(() => vi.unstubAllGlobals());

  test("on a computer it is a plain download link", () => {
    mediaMatches(() => false);
    render(<SaveMediaButton url="https://files.example/clip-1.mp4" name="clip-1.mp4" />);
    const link = screen.getByRole("link", { name: "Download" });
    expect(link.getAttribute("download")).toBe("clip-1.mp4");
  });

  test("on a phone the first tap gets it ready and the second opens the share sheet", async () => {
    touchScreen();
    const share = vi.fn(async () => {});
    vi.stubGlobal("navigator", { ...navigator, canShare: () => true, share });
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: true, blob: async () => new Blob(["v"], { type: "video/mp4" }) })),
    );
    render(<SaveMediaButton url="https://files.example/clip-1.mp4" name="clip-1.mp4" />);
    fireEvent.click(screen.getByRole("button", { name: "Save to phone" }));
    const ready = await screen.findByRole("button", { name: "Save or share" });
    fireEvent.click(ready);
    await waitFor(() => expect(share).toHaveBeenCalledOnce());
  });
});
