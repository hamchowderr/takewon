import { describe, expect, test } from "vitest";
import type { Doc } from "../../_generated/dataModel";
import { checkCanStart, clearedFor, pageAddresses, pageToOpen } from "./record";

const before = (fields: Partial<Doc<"takeRecordings">> = {}) =>
  ({
    _id: "r1",
    url: "https://old.example/",
    status: "done",
    steps: [{ do: "scroll", direction: "down", amount: 400 }],
    ...fields,
  }) as unknown as Doc<"takeRecordings">;

describe("what a request to record a take asks for", () => {
  test("the page and site are cleaned, and an empty page is left for the agent to find", () => {
    expect(pageAddresses({ url: " example.com " })).toEqual({ url: "https://example.com/" });
    expect(pageAddresses({})).toEqual({ url: "" });
    expect(pageAddresses({ site: { url: "neon.tech", share: true } })).toEqual({
      url: "",
      site: { url: "https://neon.tech/", share: true },
    });
    expect(pageAddresses({ site: { url: "neon.tech" } }).site).toEqual({
      url: "https://neon.tech/",
      share: false,
    });
  });

  test("an address that is not a web page is refused", () => {
    expect(() => pageAddresses({ url: "javascript:alert(1)" })).toThrow();
    expect(() => pageAddresses({ site: { url: "not a page" } })).toThrow();
  });

  test("a take being recorded, or recorded again with no clicks, cannot start", () => {
    expect(() => checkCanStart(before({ status: "recording" }), false)).toThrow();
    expect(() => checkCanStart(null, true)).toThrow();
    expect(() => checkCanStart(before({ steps: [] }), true)).toThrow();
    expect(() => checkCanStart(before(), true)).not.toThrow();
    expect(() => checkCanStart(null, false)).not.toThrow();
  });

  test("recording again opens the old page; a search opens none", () => {
    const ask = { again: false, findAnother: false, url: "https://new.example/" };
    expect(pageToOpen(before(), { ...ask, again: true })).toBe("https://old.example/");
    expect(pageToOpen(before(), { ...ask, findAnother: true })).toBe("");
    expect(pageToOpen(null, { ...ask, site: { url: "https://s/", share: false } })).toBe("");
    expect(pageToOpen(before(), ask)).toBe("https://new.example/");
  });

  test("a new page clears the old path, and a new search avoids the pages turned down", () => {
    expect(clearedFor(before(), true, false)).toEqual({});
    expect(clearedFor(before(), false, false)).toEqual({
      steps: undefined,
      previewId: undefined,
      pageTitle: undefined,
      avoid: undefined,
    });
    const avoided = Array.from({ length: 10 }, (_, n) => `https://p${n}/`);
    expect(clearedFor(before({ avoid: avoided }), false, true).avoid).toEqual([
      ...avoided.slice(1),
      "https://old.example/",
    ]);
  });
});
