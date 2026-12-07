import { describe, expect, test } from "vitest";

import {
  BUSINESS_ANSWER_MAX,
  BUSINESS_QUESTIONS,
  businessLinks,
  businessText,
  cleanBusiness,
} from "../src";

describe("what a team says about its business", () => {
  test("asks four questions, each with an example", () => {
    expect(BUSINESS_QUESTIONS.map((question) => question.key)).toEqual([
      "about",
      "audience",
      "promise",
      "links",
    ]);
    for (const question of BUSINESS_QUESTIONS) expect(question.example.length).toBeGreaterThan(20);
  });

  test("is trimmed, kept short and leaves empty answers out", () => {
    expect(
      cleanBusiness({ about: "  A coach.  ", audience: "   ", promise: "x".repeat(5000) }),
    ).toEqual({ about: "A coach.", promise: "x".repeat(BUSINESS_ANSWER_MAX) });
  });

  test("finds each link once, in order", () => {
    expect(
      businessLinks("Site: https://a.example. Also www.b.example/shop, and https://a.example"),
    ).toEqual(["https://a.example", "https://www.b.example/shop"]);
    expect(businessLinks(undefined)).toEqual([]);
  });

  test("tells the agent only what was answered", () => {
    expect(businessText(null)).toBeUndefined();
    expect(businessText({ about: " " })).toBeUndefined();
    const text = businessText({ about: "Dana, a coach.", links: "https://dana.example" });
    expect(text).toContain("Who they are and what they offer: Dana, a coach.");
    expect(text).toContain("Their links: https://dana.example");
    expect(text).not.toContain("Who it is for");
  });
});
