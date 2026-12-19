import { api } from "@convex/_generated/api";
import { render } from "@testing-library/react";
import { afterEach, describe, expect, test } from "vitest";

import { DEFAULT_APPEARANCE, LOOK_STORAGE_KEY } from "@/lib/appearance";
import { answerQuery } from "@/test/convex";

import { AppearanceSync } from "./appearance-sync";

/** The signed-in person's look comes from their account and is put on the page. */
describe("keeping the page in the person's look", () => {
  afterEach(() => {
    document.documentElement.removeAttribute("data-look-font");
    localStorage.clear();
  });

  test("the account's look goes on the page and is kept for the next load", () => {
    answerQuery(api.team.profiles.appearance, { ...DEFAULT_APPEARANCE, font: "inter" });
    render(<AppearanceSync />);
    expect(document.documentElement.getAttribute("data-look-font")).toBe("inter");
    expect(localStorage.getItem(LOOK_STORAGE_KEY)).toContain("inter");
  });

  test("while the account is still loading, the page is left as it is", () => {
    document.documentElement.setAttribute("data-look-font", "roboto");
    render(<AppearanceSync />);
    expect(document.documentElement.getAttribute("data-look-font")).toBe("roboto");
  });
});
