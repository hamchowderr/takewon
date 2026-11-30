import { getStep } from "@takewon/step-catalog";
import { describe, expect, test } from "vitest";

import {
  AUDIOGRAM_STEP,
  audiogramSettingsFromKit,
  BUILTIN_AUDIOGRAM_KITS,
  builtinEntry,
} from "../src";

const entryOf = (id: string) => builtinEntry(id);

describe("audiogram kits", () => {
  test("each kit gives settings the Audio With Cover Art step accepts and draws", () => {
    expect(BUILTIN_AUDIOGRAM_KITS.length).toBeGreaterThanOrEqual(4);
    const step = getStep(AUDIOGRAM_STEP)!;
    for (const kit of BUILTIN_AUDIOGRAM_KITS) {
      expect(kit.kitKind).toBe("audiogram");
      const made = audiogramSettingsFromKit(kit, entryOf)!;
      const input = step.input.parse({
        audio_url: "https://files.example.com/a.mp3",
        image_url: "https://files.example.com/art.png",
        wave_color: "white",
        ...made.settings,
      });
      const request = step.toRequest!(input, {}) as { filters: { filter: string }[] };
      // The wave is drawn across the whole width of the video.
      expect(request.filters[0].filter, kit.id).toMatch(
        new RegExp(`showwaves=s=(${made.settings.width}x|[^[]*scale=${made.settings.width}:)`),
      );
    }
  });

  test("the vertical kit makes a tall frame with big peaks in the middle", () => {
    const kit = builtinEntry("builtin:kit/audiogram-vertical")!;
    expect(audiogramSettingsFromKit(kit, entryOf)!.settings).toMatchObject({
      width: 1080,
      height: 1920,
      wave_style: "peaks",
      wave_place: "middle",
      wave_size: "large",
      fill: "blur",
    });
  });

  test("anything that is not an audiogram kit gives nothing", () => {
    expect(audiogramSettingsFromKit(builtinEntry("builtin:kit/titles-bold")!, entryOf)).toBeNull();
  });
});
