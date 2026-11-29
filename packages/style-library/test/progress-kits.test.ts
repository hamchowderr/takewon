import { getStep, PROGRESS_BAR_STEP } from "@takewon/step-catalog";
import { describe, expect, test } from "vitest";

import {
  BUILTIN_PROGRESS_KITS,
  builtinEntry,
  type ProgressKitItem,
  progressSettingsFromKit,
} from "../src";

const entryOf = (id: string) => builtinEntry(id);
const kit = (slug: string) => builtinEntry(`builtin:kit/${slug}`)!;

describe("progress bar kits", () => {
  test("each kit points at the progress bar with settings the step accepts", () => {
    expect(BUILTIN_PROGRESS_KITS.length).toBeGreaterThanOrEqual(4);
    const step = getStep(PROGRESS_BAR_STEP)!;
    for (const one of BUILTIN_PROGRESS_KITS) {
      expect(one.kitKind).toBe("progress");
      const [item] = one.body.items as ProgressKitItem[];
      expect(builtinEntry(item.ref)).not.toBeNull();
      const made = progressSettingsFromKit(one, entryOf, [30, 95])!;
      expect(made.step).toBe(PROGRESS_BAR_STEP);
      expect(() =>
        step.input.parse({ video_url: "https://files.example.com/a.mp4", ...made.settings }),
      ).not.toThrow();
    }
  });

  test("only the chapter kit marks the chapters it is given", () => {
    expect(progressSettingsFromKit(kit("progress-chapters"), entryOf, [30, 95])!.settings).toEqual({
      place: "bottom",
      thickness: 10,
      track: "faint",
      chapters: "0:30, 1:35",
    });
    expect(progressSettingsFromKit(kit("progress-thin"), entryOf, [30])!.settings.chapters).toBe(
      "",
    );
  });

  test("anything that is not a progress kit gives nothing", () => {
    expect(progressSettingsFromKit(kit("titles-bold"), entryOf)).toBeNull();
  });
});
