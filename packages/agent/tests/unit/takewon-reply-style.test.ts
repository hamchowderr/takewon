import { describe, expect, test } from "vitest";
import { TAKEWON_INSTRUCTIONS } from "../../src/mastra/takewon/tools";

describe("how the builder writes its replies", () => {
  test("short for the side panel, steps by title, never by id", () => {
    expect(TAKEWON_INSTRUCTIONS).toContain("narrow side panel");
    expect(TAKEWON_INSTRUCTIONS).toContain("never by their ids");
    expect(TAKEWON_INSTRUCTIONS).toContain("Do not start every line with a bold label");
  });
});
