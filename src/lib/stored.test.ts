import { beforeEach, describe, expect, test } from "vitest";
import { readStored, storedKey, writeStored } from "./stored";

describe("stored settings", () => {
  beforeEach(() => window.localStorage.clear());

  test("keys start with the product's name", () => {
    expect(storedKey("calendar-view")).toBe("takewon:calendar-view");
  });

  test("writes and reads back", () => {
    writeStored("calendar-view", "week");
    expect(readStored("calendar-view")).toBe("week");
    expect(window.localStorage.getItem("takewon:calendar-view")).toBe("week");
  });

  test("nothing saved reads as null", () => {
    expect(readStored("project-layout")).toBeNull();
  });
});
