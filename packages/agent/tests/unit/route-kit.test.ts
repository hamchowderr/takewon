import { describe, expect, test } from "vitest";
import { organizationOf } from "../../src/mastra/takewon/route-kit";

// The pieces every signed /takewon route shares.

describe("which team a request is for", () => {
  test("a short organization id is taken, anything else is not", () => {
    expect(organizationOf({ organizationId: "org_1" })).toBe("org_1");
    expect(organizationOf({ organizationId: "" })).toBeUndefined();
    expect(organizationOf({ organizationId: "x".repeat(201) })).toBeUndefined();
    expect(organizationOf({ organizationId: 7 })).toBeUndefined();
    expect(organizationOf(undefined)).toBeUndefined();
  });
});
