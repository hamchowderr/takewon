import { describe, expect, it } from "vitest";
import { sharedEnd } from "./team/trial";

describe("sharedEnd", () => {
  it("is the soonest end of the mailbox's earlier unbought trials", () => {
    expect(sharedEnd([{ endsAt: 30 }, { endsAt: 20 }])).toBe(20);
  });

  it("is null with no earlier trial, or when any of them was bought", () => {
    expect(sharedEnd([])).toBeNull();
    expect(sharedEnd([{ endsAt: 20 }, { endsAt: 30, paidAt: 10 }])).toBeNull();
  });
});
