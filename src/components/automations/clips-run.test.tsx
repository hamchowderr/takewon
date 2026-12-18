import { describe, expect, it } from "vitest";

import { clipState } from "./clips-run";

type Step = NonNullable<Parameters<typeof clipState>[1]>;

function step(
  fields: Omit<Partial<Step>, "jobs"> & { jobs: Partial<Step["jobs"][number]>[] },
): Step {
  return { status: "running", retryAt: null, stage: "cut", ...fields } as unknown as Step;
}

const cut = step({
  status: "done",
  jobs: [{ status: "done", outputs: ["https://files.example/clip-1.mp4"] }],
});

describe("clipState", () => {
  it("shows the saved clip when Caption video was done in the same save", () => {
    const caption = step({ status: "done", stage: undefined, jobs: [] });
    expect(clipState(0, cut, caption)).toEqual({
      state: "ready",
      url: "https://files.example/clip-1.mp4",
    });
  });

  it("waits for Caption video's own job when it captions the clip itself", () => {
    const caption = step({ status: "running", stage: undefined, jobs: [{ status: "running" }] });
    expect(clipState(0, cut, caption)).toEqual({ state: "captioning" });
  });

  it("shows Caption video's file when it made one", () => {
    const caption = step({
      status: "done",
      stage: undefined,
      jobs: [{ status: "done", outputs: ["https://files.example/captioned-1.mp4"] }],
    });
    expect(clipState(0, cut, caption)).toEqual({
      state: "ready",
      url: "https://files.example/captioned-1.mp4",
    });
  });
});
