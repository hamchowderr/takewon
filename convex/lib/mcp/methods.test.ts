import { describe, expect, it } from "vitest";
import { METHODS, completionTarget, knownArguments, maxAge, pollSize } from "./methods";

describe("MCP method helpers", () => {
  it("reads a completion target from a prompt or resource ref", () => {
    expect(completionTarget({ type: "ref/prompt", name: "p" })).toEqual({
      type: "ref/prompt",
      name: "p",
    });
    expect(completionTarget({ type: "ref/resource", uri: "x://y" })).toEqual({
      type: "ref/resource",
      uri: "x://y",
    });
    expect(completionTarget({ type: "ref/prompt" })).toBeNull();
    expect(completionTarget({})).toBeNull();
  });

  it("keeps only the string arguments the client filled in", () => {
    expect(knownArguments({ arguments: { a: "1", b: 2 } })).toEqual({ a: "1" });
    expect(knownArguments({ arguments: "no" })).toEqual({});
    expect(knownArguments(null)).toEqual({});
  });

  it("bounds the poll size from 1 to 100, with 50 by default", () => {
    expect(pollSize(undefined)).toBe(50);
    expect(pollSize(0)).toBe(50);
    expect(pollSize(7.9)).toBe(7);
    expect(pollSize(500)).toBe(100);
  });

  it("takes a positive max age only", () => {
    expect(maxAge(1000)).toBe(1000);
    expect(maxAge(0)).toBeNull();
    expect(maxAge("5")).toBeNull();
  });

  it("does not treat object keys as methods", () => {
    expect(METHODS.get("constructor")).toBeUndefined();
    expect(METHODS.has("tools/call")).toBe(true);
  });
});
