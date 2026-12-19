import { afterEach, describe, expect, test } from "vitest";
import { api } from "../_generated/api";
import { addPerson, addTeam, backend } from "../test.setup";
import { connectToolkit, fakeToolkitStorage } from "../test.toolkit";

// The agent shares Library files in chat apps by short ID (library.shareLinks): each comes
// with a week-long link to the file itself, for members of the team only.

let toolkit: ReturnType<typeof fakeToolkitStorage> | null = null;
afterEach(() => {
  toolkit?.restore();
  toolkit = null;
});

async function studio() {
  toolkit = fakeToolkitStorage();
  const t = backend();
  const team = await addTeam(t, "Salt House");
  const maya = await addPerson(t, "Maya Ortiz", [team], "owner");
  const other = await addTeam(t, "Other Team");
  const sam = await addPerson(t, "Sam Stone", [other], "owner");
  await connectToolkit(t, team, maya.id);
  await t.run(async (ctx) => {
    await ctx.db.insert("libraryItems", {
      organizationId: team,
      shortId: "C99",
      kind: "video",
      source: "automation",
      title: "Hook 1",
      key: "Clips/Hook 1.mp4",
      details: { filesize: 4_000_000 },
      tags: [],
      searchText: "C99 Hook 1",
      createdBy: maya.id,
    });
  });
  return { t, team, maya, sam };
}

describe("sharing Library files in a chat app", () => {
  test("gives each file found by short ID with a link signed for a week", async () => {
    const { team, maya } = await studio();
    const shared = await maya.as.action(api.library.library.shareLinks, {
      organizationId: team,
      shortIds: ["c99", "C404"],
    });
    expect(shared).toHaveLength(1);
    expect(shared[0]).toMatchObject({
      shortId: "C99",
      title: "Hook 1",
      kind: "video",
      size: 4_000_000,
    });
    expect(shared[0]!.url).toContain("Clips/Hook 1.mp4");
    expect(shared[0]!.url).toContain(`expires=${7 * 24 * 60 * 60}`);
    expect(shared[0]!.expiresAt - Date.now()).toBeGreaterThan(6 * 24 * 60 * 60 * 1000);
  });

  test("someone from another team gets nothing", async () => {
    const { team, sam } = await studio();
    await expect(
      sam.as.action(api.library.library.shareLinks, { organizationId: team, shortIds: ["C99"] }),
    ).rejects.toThrow();
  });
});
