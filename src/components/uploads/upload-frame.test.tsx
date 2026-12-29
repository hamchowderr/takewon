import { fireEvent, render, screen } from "@testing-library/react";
import { expect, test } from "vitest";

import { UploadFrame } from "./upload-media";

test("a video tile shows what the file is until its frame is drawn, never a black box", () => {
  const { container } = render(<UploadFrame kind="video" url="https://files.example/c15.mp4" />);
  const tile = container.firstElementChild!;
  const video = screen.getByTestId("upload-frame-video");
  expect(tile.className).not.toContain("bg-black");
  expect(video.className).toContain("opacity-0");
  expect(tile.querySelector("svg")).not.toBeNull();

  fireEvent.loadedData(video);
  expect(tile.className).toContain("bg-black");
  expect(video.className).not.toContain("opacity-0");
  expect(tile.querySelector("svg")).toBeNull();
});
