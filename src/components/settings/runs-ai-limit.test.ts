import { describe, expect, test } from "vitest";

import { dollarsOf } from "./runs-settings";

describe("the AI limit as typed", () => {
  test("reads dollars with or without the sign, and blank as no limit", () => {
    expect(dollarsOf("$1.50")).toBe(1.5);
    expect(dollarsOf(" 2 ")).toBe(2);
    expect(dollarsOf("  ")).toBeNull();
    expect(dollarsOf("$")).toBeNull();
  });
});
