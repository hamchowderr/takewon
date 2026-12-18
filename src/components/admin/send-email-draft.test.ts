import { describe, expect, test } from "vitest";

import { draftOf, peopleText } from "./send-email-view";

describe("the email a broadcast sends", () => {
  const words = { subject: "Hi", heading: "", body: "Text", label: "", url: "" };

  test("leaves out a heading and a button nobody wrote", () => {
    expect(draftOf(words, "news")).toEqual({ subject: "Hi", body: "Text", audience: "news" });
    expect(draftOf({ ...words, heading: "  " }, "news")).not.toHaveProperty("heading");
  });

  test("keeps a heading, and a button once either half is written", () => {
    const draft = draftOf({ ...words, heading: "New", url: "https://example.com" }, "accounts");
    expect(draft).toMatchObject({
      heading: "New",
      audience: "accounts",
      button: { label: "", url: "https://example.com" },
    });
  });

  test("names how many it reaches", () => {
    expect(peopleText(1)).toBe("1 person");
    expect(peopleText(0)).toBe("0 people");
  });
});
