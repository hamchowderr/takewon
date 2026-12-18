import { describe, expect, it } from "vitest";
import { wrongPlace } from "./integrations/telegram";

describe("wrongPlace", () => {
  it("sends a person's code to a private chat and a group's code to a group", () => {
    expect(wrongPlace("person", true)).toBe("use_in_private");
    expect(wrongPlace("group", false)).toBe("use_in_group");
  });

  it("is null where the code belongs", () => {
    expect(wrongPlace("person", false)).toBeNull();
    expect(wrongPlace("group", true)).toBeNull();
  });
});
