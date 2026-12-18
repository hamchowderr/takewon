import { describe, expect, it } from "vitest";
import type { Doc } from "./_generated/dataModel";
import { type Tip, timeAllows, trialAllows } from "./team/trialTips";

const trial = { ownerId: "u1", endsAt: 10 } as Doc<"teamTrials">;
const paid = { ...trial, paidAt: 5 } as Doc<"teamTrials">;
const trialTips: Tip[] = [
  "first_upload",
  "clips_ready",
  "every_upload",
  "come_back",
  "come_back_later",
];

describe("trialAllows", () => {
  it("sends the thanks only after buying, whether or not trials are on", () => {
    expect(trialAllows("thanks", paid, false)).toBe(true);
    expect(trialAllows("thanks", trial, true)).toBe(false);
  });

  it("sends the other tips only before buying and while trials are on", () => {
    for (const tip of trialTips) {
      expect(trialAllows(tip, trial, true)).toBe(true);
      expect(trialAllows(tip, trial, false)).toBe(false);
      expect(trialAllows(tip, paid, true)).toBe(false);
    }
  });

  it("sends nothing without an owner or on a repeat trial", () => {
    expect(trialAllows("thanks", null, true)).toBe(false);
    expect(trialAllows("thanks", { ...paid, ownerId: undefined } as Doc<"teamTrials">, true)).toBe(
      false,
    );
    expect(
      trialAllows("first_upload", { ...trial, repeatOf: "email" } as Doc<"teamTrials">, true),
    ).toBe(false);
  });
});

describe("timeAllows", () => {
  it("sends upload and clips tips during the trial, come-back tips after, thanks any time", () => {
    for (const tip of ["first_upload", "every_upload", "clips_ready"] as Tip[]) {
      expect([timeAllows(tip, true), timeAllows(tip, false)]).toEqual([true, false]);
    }
    for (const tip of ["come_back", "come_back_later"] as Tip[]) {
      expect([timeAllows(tip, true), timeAllows(tip, false)]).toEqual([false, true]);
    }
    expect([timeAllows("thanks", true), timeAllows("thanks", false)]).toEqual([true, true]);
  });
});
