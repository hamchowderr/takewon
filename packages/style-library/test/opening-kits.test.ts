import { motionRequest, NO_MOTION_SETUP, TITLE_DESIGNS } from "@takewon/automation-core";
import { describe, expect, test } from "vitest";

import {
  BUILTIN_LOGO_DESIGNS,
  BUILTIN_OPENING_KITS,
  builtinEntry,
  type OpeningKitItem,
  titleDesignId,
  withOpeningKit,
} from "../src";

const entryOf = (id: string) => builtinEntry(id);
const kit = (slug: string) => builtinEntry(`builtin:kit/${slug}`)!;

describe("openings kits", () => {
  test("every logo design the toolkit draws is a library entry", () => {
    expect(BUILTIN_LOGO_DESIGNS).toHaveLength(TITLE_DESIGNS.logo.length);
    expect(builtinEntry(titleDesignId("logo", "sting"))!.body.toolkit).toEqual({
      type: "logo",
      options: { design: "sting" },
    });
  });

  test("each kit says how the video opens, and every ref exists", () => {
    expect(BUILTIN_OPENING_KITS.length).toBeGreaterThanOrEqual(4);
    for (const one of BUILTIN_OPENING_KITS) {
      expect(one.kitKind).toBe("opening");
      const items = one.body.items as OpeningKitItem[];
      expect(items.filter((item) => item.role === "opening")).toHaveLength(1);
      for (const item of items)
        expect(builtinEntry(item.ref), `${one.id} -> ${item.ref}`).not.toBeNull();
    }
  });

  test("the logo sting opens on the logo alone, and the request draws a sting", () => {
    const setup = withOpeningKit(NO_MOTION_SETUP, kit("open-logo-sting"), entryOf);
    expect(setup.style.opening).toBe("logo");
    expect(setup.style.designs?.logo).toBe("sting");
    const request = motionRequest(
      "u",
      { pieces: [{ type: "logo", start: 0, duration: 2, title: "" }], sounds: [] },
      setup,
      {},
    );
    expect((request.pieces as { design?: string }[])[0].design).toBe("sting");
  });

  test("a cold open opens on nothing and drops an earlier logo design", () => {
    const stung = withOpeningKit(NO_MOTION_SETUP, kit("open-logo-sting"), entryOf);
    const cold = withOpeningKit(stung, kit("open-cold"), entryOf);
    expect(cold.style.opening).toBe("none");
    expect(cold.style.designs?.logo).toBeUndefined();
  });

  test("anything that is not an openings kit leaves the setup alone", () => {
    const other = builtinEntry("builtin:kit/titles-bold")!;
    expect(withOpeningKit(NO_MOTION_SETUP, other, entryOf)).toBe(NO_MOTION_SETUP);
  });
});
