import { api } from "@convex/_generated/api";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, test, vi } from "vitest";

import { actionOf, answerQuery, mutationOf } from "@/test/convex";
import { EMPTY_LIBRARY } from "@/test/library";
import { renderInApp } from "@/test/render";

import { LibraryView } from "./library-view";

/** An upload the bucket refuses stays on the Library with the reason and a way to retry. */

const put = vi.hoisted(() => vi.fn());
vi.mock("@/lib/upload", () => ({ putWithProgress: put }));

const STORAGE = { bucket: "takewon", publicUrl: null, baseUrl: "https://toolkit.example" };
const EPISODE = {
  _id: "i1",
  _creationTime: 0,
  shortId: "V1",
  kind: "video",
  source: "upload",
  title: "Episode 4",
  tags: [],
  rating: null,
  duration: 412,
  automationName: null,
  parent: null,
  client: null,
  made: 0,
  searchable: "no",
};

beforeEach(() => {
  put.mockReset();
  answerQuery(api.library.storage.get, STORAGE);
  answerQuery(api.library.storage.listUploads, []);
  answerQuery(api.library.links.recent, []);
  answerQuery(api.library.library.list, { ...EMPTY_LIBRARY, items: [EPISODE] });
  actionOf(api.library.storage.previewLinks).mockResolvedValue([]);
  actionOf(api.library.library.previewLinks).mockResolvedValue([]);
  actionOf(api.library.storage.startUpload).mockResolvedValue({
    uploadId: "u9",
    uploadUrl: "https://r2.example/put",
    parts: null,
  });
  mutationOf(api.library.storage.removeUpload).mockResolvedValue(null);
  mutationOf(api.library.storage.finishUpload).mockResolvedValue(null);
});

function dropFile(container: HTMLElement, name: string) {
  const page = container.querySelector("[data-library-page]")!;
  const files = [new File(["x"], name, { type: "video/mp4" })];
  fireEvent.dragOver(page, { dataTransfer: { types: ["Files"], files } });
  fireEvent.drop(page, { dataTransfer: { types: ["Files"], files } });
}

describe("an upload that fails", () => {
  test("stays on the page with the reason, and Try again sends it", async () => {
    // The bucket refuses the first PUT (as CORS does), then takes it.
    put.mockRejectedValueOnce(new Error("Network error")).mockResolvedValue(undefined);
    const { container } = renderInApp(<LibraryView />);
    dropFile(container, "Talk.mp4");

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Talk.mp4 couldn't upload.");
    expect(alert).toHaveTextContent("CORS rule allows PUT");
    expect(mutationOf(api.library.storage.removeUpload)).toHaveBeenCalledWith({ uploadId: "u9" });

    await userEvent.setup().click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(mutationOf(api.library.storage.finishUpload)).toHaveBeenCalled());
    expect(actionOf(api.library.storage.startUpload)).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  test("can be dismissed", async () => {
    put.mockRejectedValue(new Error("Network error"));
    const { container } = renderInApp(<LibraryView />);
    dropFile(container, "Talk.mp4");
    await screen.findByRole("alert");
    await userEvent.setup().click(screen.getByRole("button", { name: "Dismiss Talk.mp4" }));
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
