import { describe, expect, test } from "vitest";

import { api } from "../_generated/api";
import { teamSpelling } from "../lib/brandKits";
import { checkedSpelling, MAX_SPELLING, MAX_SPELLING_LENGTH } from "../lib/spelling";
import { addPerson, addTeam, backend } from "../test.setup";

describe("words to spell right", () => {
  test("are kept trimmed, one per entry, without blanks or repeats", () => {
    expect(
      checkedSpelling([" Claude Code ", "", "claude   code", "Remotion", "Vercel  AI SDK"]),
    ).toEqual(["Claude Code", "Remotion", "Vercel AI SDK"]);
    expect(checkedSpelling(undefined)).toEqual([]);
  });

  test("refuse a list too long or a word too long, in plain words", () => {
    const many = Array.from({ length: MAX_SPELLING + 1 }, (_, n) => `Word ${n}`);
    expect(() => checkedSpelling(many)).toThrow(/up to 50 words/);
    expect(() => checkedSpelling(["x".repeat(MAX_SPELLING_LENGTH + 1)])).toThrow(/50 characters/);
  });

  test("are saved in the team's kit and given to its toolkit jobs", async () => {
    const t = backend();
    const team = await addTeam(t, "Salt House");
    const owner = await addPerson(t, "Maya Ortiz", [team], "owner");
    expect(await t.run((ctx) => teamSpelling(ctx, team))).toEqual([]);
    await owner.as.mutation(api.style.brandKits.save, {
      organizationId: team,
      kit: { spelling: ["Claude Code", " ", "Remotion", "remotion"] },
    });
    const page = await owner.as.query(api.style.brandKits.get, { organizationId: team });
    expect(page?.own.spelling).toEqual(["Claude Code", "Remotion"]);
    expect(await t.run((ctx) => teamSpelling(ctx, team))).toEqual(["Claude Code", "Remotion"]);

    // Saving the kit without any leaves the list empty again.
    await owner.as.mutation(api.style.brandKits.save, { organizationId: team, kit: {} });
    expect(await t.run((ctx) => teamSpelling(ctx, team))).toEqual([]);
  });
});
