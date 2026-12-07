// @vitest-environment node
import { ConvexError } from "convex/values";
import { describe, expect, test } from "vitest";

import { isAuthError } from "./auth-errors";

describe("isAuthError", () => {
  test("sign-in failures count", () => {
    expect(isAuthError(new Error("Unauthenticated call to function"))).toBe(true);
    expect(isAuthError(new ConvexError("Not authorized"))).toBe(true);
  });

  test("other failures do not, so the call is retried with a fresh token", () => {
    expect(isAuthError(new Error("Team not found"))).toBe(false);
    expect(isAuthError(new ConvexError({ code: "LIMIT" }))).toBe(false);
    expect(isAuthError("auth")).toBe(false);
  });
});
