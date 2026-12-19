import { api } from "@convex/_generated/api";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { describe, expect, test, vi } from "vitest";

import { answerQuery } from "@/test/convex";
import { renderInApp } from "@/test/render";

import { RunDialog } from "./run-dialog";

const STORAGE = { bucket: "media", endpoint: "https://s3.example.com" };

function openDialog(props: Partial<Parameters<typeof RunDialog>[0]> = {}) {
  const start = vi.fn(async () => {});
  renderInApp(
    <RunDialog
      open
      onOpenChange={vi.fn()}
      startsOnUpload={false}
      start={start}
      onUploadedOnly={vi.fn()}
      {...props}
    />,
  );
  return { start };
}

describe("Try it on one file", () => {
  test("waits for the storage answer before offering a place to drop", () => {
    answerQuery(api.library.storage.listUploads, []);
    openDialog();
    expect(screen.queryByRole("button", { name: /Drop a file here/ })).toBeNull();
  });

  test("offers a place to drop a file, and lists only ready uploads", () => {
    answerQuery(api.library.storage.get, STORAGE);
    answerQuery(api.library.storage.listUploads, [
      { _id: "u1", fileName: "ready.mp4", size: 2048, status: "ready" },
      { _id: "u2", fileName: "half.mp4", size: 2048, status: "uploading" },
    ]);
    openDialog();
    expect(screen.getByRole("button", { name: /Drop a file here/ })).toBeInTheDocument();
    expect(screen.getByText("Or use one you already uploaded")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /ready\.mp4/ })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /half\.mp4/ })).toBeNull();
  });

  test("says nothing about past uploads when there are none", () => {
    answerQuery(api.library.storage.get, STORAGE);
    answerQuery(api.library.storage.listUploads, []);
    openDialog();
    expect(screen.queryByText("Or use one you already uploaded")).toBeNull();
  });

  test("runs with no file when asked, and only when offered", async () => {
    answerQuery(api.library.storage.get, STORAGE);
    answerQuery(api.library.storage.listUploads, []);
    const { start } = openDialog();
    fireEvent.click(screen.getByRole("button", { name: "Run without a file" }));
    await waitFor(() => expect(start).toHaveBeenCalledWith());
  });

  test("a step list that needs a file offers no run without one", () => {
    answerQuery(api.library.storage.get, STORAGE);
    answerQuery(api.library.storage.listUploads, []);
    openDialog({ withoutFile: false });
    expect(screen.queryByRole("button", { name: "Run without a file" })).toBeNull();
  });

  test("with one trigger, asks nothing about triggers", () => {
    answerQuery(api.library.storage.get, STORAGE);
    answerQuery(api.library.storage.listUploads, []);
    openDialog({ triggers: [{ id: "__trigger", label: "Trigger 1" }], onTriggerChange: vi.fn() });
    expect(screen.queryByRole("combobox", { name: "Run the steps of" })).toBeNull();
  });
});
