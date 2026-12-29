import { describe, expect, it } from "vitest";
import { triggerAsSent } from "../../src/mastra/takewon/trigger-shape";

describe("an upload trigger as sent", () => {
  it("keeps a From place and Name words", () => {
    expect(
      triggerAsSent({ kind: "trigger:upload", from: "zoom", nameHas: ["call", "coaching"] }),
    ).toEqual({ kind: "upload", fileType: "any", from: "zoom", nameHas: ["call", "coaching"] });
  });

  it("says why a place it does not know is wrong", () => {
    expect(() => triggerAsSent({ kind: "upload", from: "fax" })).toThrow(/from:/);
  });
});
