import { afterEach, describe, expect, test } from "vitest";

import { api } from "./_generated/api";
import { addPerson, addTeam, backend } from "./test.setup";
import { connectToolkit, fakeToolkitStorage } from "./test.toolkit";

/**
 * The Library, Uploads and Outputs pages ask for links to show their files in batches of
 * 25. The toolkit signs a batch in one request, not one per file (dash-h0sh.4).
 */
let toolkit: ReturnType<typeof fakeToolkitStorage> | null = null;
afterEach(() => toolkit?.restore());

async function library(options: { signMany?: boolean } = {}) {
  toolkit = fakeToolkitStorage(options);
  const t = backend();
  const team = await addTeam(t, "Salt House");
  const owner = await addPerson(t, "Maya Ortiz", [team], "owner");
  await connectToolkit(t, team, owner.id);
  const add = (shortId: string, fields: { key?: string; url?: string }) =>
    t.run((ctx) =>
      ctx.db.insert("libraryItems", {
        organizationId: team,
        shortId,
        kind: "video",
        source: "upload",
        title: shortId,
        tags: [],
        searchText: shortId,
        createdBy: owner.id,
        ...fields,
      }),
    );
  return { team, owner, add, toolkit };
}

describe("preview links for library files", () => {
  test("a page of files is signed in one request", async () => {
    const { team, owner, add, toolkit } = await library();
    const ids = await Promise.all(
      Array.from({ length: 25 }, (_, n) => add(`V${n}`, { key: `outputs/clip-${n}.mp4` })),
    );
    const links = await owner.as.action(api.library.previewLinks, {
      organizationId: team,
      itemIds: ids,
    });
    expect(links).toHaveLength(25);
    const first = links.find((link) => link.itemId === ids[0]);
    expect(first?.url).toBe(
      `https://r2.example/test-bucket/teams/${team}/outputs/clip-0.mp4?method=GET&expires=21600&signature=fake`,
    );
    expect(toolkit.calls.filter((call) => call.request.startsWith("sign"))).toHaveLength(1);
  });

  test("a file kept at an outside address is shown from there, unsigned", async () => {
    const { team, owner, add, toolkit } = await library();
    const outside = await add("V1", { url: "https://cdn.example/clip.mp4" });
    const ours = await add("V2", { key: "outputs/ours.mp4" });
    const links = await owner.as.action(api.library.previewLinks, {
      organizationId: team,
      itemIds: [outside, ours],
    });
    expect(new Map(links.map((link) => [link.itemId, link.url])).get(outside)).toBe(
      "https://cdn.example/clip.mp4",
    );
    expect(links).toHaveLength(2);
    expect(toolkit.calls.filter((call) => call.request.startsWith("sign"))).toHaveLength(1);
  });

  test("a toolkit from before signing many at once signs one file per request", async () => {
    const { team, owner, add, toolkit } = await library({ signMany: false });
    const one = await add("V1", { key: "outputs/one.mp4" });
    const two = await add("V2", { key: "outputs/two.mp4" });
    const links = await owner.as.action(api.library.previewLinks, {
      organizationId: team,
      itemIds: [one, two],
    });
    expect(links).toHaveLength(2);
    expect(toolkit.calls.filter((call) => call.request === "sign")).toHaveLength(2);
  });
});
