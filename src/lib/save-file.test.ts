import { afterEach, describe, expect, test, vi } from "vitest";

import { mediaMatches, touchScreen } from "@/test/media";

import { saveFile, saveFiles } from "./save-file";

/** Saving: a download on a computer, the share sheet (and so "Save Video" to Photos) on a phone. */

function sharing(result: "ok" | "cancel" | "refuse" = "ok") {
  const share = vi.fn(async () => {
    if (result === "cancel") throw new DOMException("closed", "AbortError");
    if (result === "refuse") throw new DOMException("no tap", "NotAllowedError");
  });
  vi.stubGlobal("navigator", { ...navigator, canShare: () => true, share });
  return share;
}

function downloads() {
  const clicks: string[] = [];
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    clicks.push(this.download);
  });
  vi.stubGlobal("URL", { ...URL, createObjectURL: () => "blob:x", revokeObjectURL: () => {} });
  return clicks;
}

const video = new Blob(["v"], { type: "video/mp4" });

describe("saving a file", () => {
  afterEach(() => vi.unstubAllGlobals());

  test("on a phone, it goes to the share sheet", async () => {
    touchScreen();
    const share = sharing();
    const clicks = downloads();
    expect(await saveFile("Clip 1.mp4", video)).toBe("shared");
    expect(share).toHaveBeenCalledOnce();
    expect((share.mock.calls[0] as unknown as [ShareData])[0].files?.[0]?.name).toBe("Clip 1.mp4");
    expect(clicks).toEqual([]);
  });

  test("on a phone, closing the share sheet saves nothing", async () => {
    touchScreen();
    sharing("cancel");
    const clicks = downloads();
    expect(await saveFile("Clip 1.mp4", video)).toBe("cancelled");
    expect(clicks).toEqual([]);
  });

  test("when the share sheet won't open, it downloads instead", async () => {
    touchScreen();
    sharing("refuse");
    const clicks = downloads();
    expect(await saveFile("Clip 1.mp4", video)).toBe("downloaded");
    expect(clicks).toEqual(["Clip 1.mp4"]);
  });

  test("on a computer, it downloads, even where the browser could share", async () => {
    mediaMatches(() => false);
    const share = sharing();
    const clicks = downloads();
    expect(await saveFile("Clip 1.mp4", video)).toBe("downloaded");
    expect(share).not.toHaveBeenCalled();
    expect(clicks).toEqual(["Clip 1.mp4"]);
  });

  test("several clips go to one share sheet together on a phone", async () => {
    touchScreen();
    const share = sharing();
    downloads();
    await saveFiles([
      { name: "01 a.mp4", blob: video },
      { name: "02 b.mp4", blob: video },
    ]);
    expect(share).toHaveBeenCalledOnce();
    expect((share.mock.calls[0] as unknown as [ShareData])[0].files).toHaveLength(2);
  });
});
