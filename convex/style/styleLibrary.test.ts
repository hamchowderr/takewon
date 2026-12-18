import { BUILTIN_ENTRIES } from "@takewon/style-library";
import { describe, expect, test } from "vitest";

import { api } from "../_generated/api";
import { addPerson, addTeam, backend } from "../test.setup";

async function setUp() {
  const t = backend();
  const team = await addTeam(t, "Example Studio");
  const other = await addTeam(t, "Pine Studio");
  const maya = await addPerson(t, "Maya Ortiz", [team], "owner");
  const olu = await addPerson(t, "Olu Bello", [team]);
  const stranger = await addPerson(t, "Sam Reed", [other]);
  return { t, team, other, maya, olu, stranger };
}

const entry = (over: Record<string, unknown>) => ({
  kind: "piece",
  name: "Neon Price Tag",
  summary: "A price in a glowing tag.",
  whenToUse: "When a price is said.",
  whenNotTo: "",
  tags: ["price"],
  status: "approved" as const,
  version: 1,
  body: { block: { html: "<div></div>", fields: [] } },
  createdBy: "someone",
  updatedAt: 0,
  ...over,
});

describe("the style library a team sees", () => {
  test("starts with every one of Takewon's own entries", async () => {
    const { team, maya } = await setUp();
    const { entries } = await maya.as.query(api.style.styleLibrary.list, { organizationId: team });
    expect(entries.map((one) => one.id)).toEqual(BUILTIN_ENTRIES.map((one) => one.id));
  });

  test("adds the team's saved looks and caption styles as entries", async () => {
    const { t, team, maya } = await setUp();
    await t.run(async (ctx) => {
      await ctx.db.insert("teamLooks", {
        organizationId: team,
        name: "Cafe Warm",
        frame: {
          shape: "vertical",
          fill: "blur",
          brightness: 0,
          contrast: 1.2,
          saturation: 1.3,
          warmth: 0.4,
        },
        notes: "Warm and punchy.",
        sourceName: "cafe.mp4",
        createdBy: maya.id,
        at: 0,
      });
      await ctx.db.insert("teamSettings", {
        organizationId: team,
        maxParallelJobs: 3,
        captions: {
          fixes: [],
          styles: [{ name: "Big Yellow", look: { style: "highlight", word_color: "#FFDD00" } }],
          byShape: {},
        },
      });
    });
    const { entries } = await maya.as.query(api.style.styleLibrary.list, { organizationId: team });
    const saved = entries.filter((one) => one.owner.level === "team");
    expect(saved.map((one) => [one.kind, one.name])).toEqual([
      ["grade", "Cafe Warm"],
      ["caption_look", "Big Yellow"],
    ]);
  });

  test("shows a person's own entries to them alone, and client entries with the client's name", async () => {
    const { t, team, maya, olu } = await setUp();
    await t.run(async (ctx) => {
      const clientId = await ctx.db.insert("clients", {
        organizationId: team,
        name: "Acme",
        createdBy: maya.id,
      });
      await ctx.db.insert("styleEntries", {
        organizationId: team,
        level: "profile",
        userId: maya.id,
        ...entry({ name: "Maya's Tag" }),
      });
      await ctx.db.insert("styleEntries", {
        organizationId: team,
        level: "client",
        clientId,
        ...entry({ name: "Acme Tag" }),
      });
    });
    const mine = await maya.as.query(api.style.styleLibrary.list, { organizationId: team });
    const names = (list: typeof mine) =>
      list.entries.filter((one) => one.owner.level !== "builtin").map((one) => one.name);
    expect(names(mine)).toEqual(["Maya's Tag", "Acme Tag"]);
    expect(Object.values(mine.clients)).toEqual(["Acme"]);

    const theirs = await olu.as.query(api.style.styleLibrary.list, { organizationId: team });
    expect(names(theirs)).toEqual(["Acme Tag"]);
  });

  test("never shows another team's entries, and refuses people outside the team", async () => {
    const { t, team, other, maya, stranger } = await setUp();
    await t.run((ctx) =>
      ctx.db.insert("styleEntries", { organizationId: other, level: "team", ...entry({}) }),
    );
    const { entries } = await maya.as.query(api.style.styleLibrary.list, { organizationId: team });
    expect(entries.some((one) => one.name === "Neon Price Tag")).toBe(false);
    await expect(
      stranger.as.query(api.style.styleLibrary.list, { organizationId: team }),
    ).rejects.toThrow("You are not on this team.");
  });

  test("reads one entry by id, Takewon's own or saved", async () => {
    const { t, team, other, maya } = await setUp();
    const id = await t.run((ctx) =>
      ctx.db.insert("styleEntries", { organizationId: team, level: "team", ...entry({}) }),
    );
    const theirs = await t.run((ctx) =>
      ctx.db.insert("styleEntries", { organizationId: other, level: "team", ...entry({}) }),
    );
    const read = (one: string) =>
      maya.as.query(api.style.styleLibrary.get, { organizationId: team, id: one });
    expect((await read("builtin:piece/stat"))?.name).toBe("Stat Card");
    expect((await read(`saved:${id}`))?.name).toBe("Neon Price Tag");
    expect(await read(`saved:${theirs}`)).toBeNull();
    expect(await read("builtin:piece/nothing")).toBeNull();
    expect(await read("bold-hook")).toBeNull();
  });
});

describe("what the agent and AI apps are told", () => {
  test("search finds the best matches first, each with when to use it", async () => {
    const { t, team, maya } = await setUp();
    await t.run((ctx) =>
      ctx.db.insert("styleEntries", { organizationId: team, level: "team", ...entry({}) }),
    );
    const found = await maya.as.query(api.style.styleLibrary.search, {
      organizationId: team,
      query: "price tag",
    });
    expect(found.total).toBeGreaterThan(0);
    expect(found.entries[0]).toMatchObject({
      name: "Neon Price Tag",
      kind: "Motion graphic",
      owner: "Team",
      when_to_use: "When a price is said.",
      draft: false,
    });
    const sounds = await maya.as.query(api.style.styleLibrary.search, {
      organizationId: team,
      kind: "sound",
      limit: 3,
    });
    expect(sounds.entries).toHaveLength(3);
    expect(sounds.total).toBeGreaterThan(3);
    expect(sounds.entries.every((one) => one.kind === "Sound effect")).toBe(true);
    const all = await maya.as.query(api.style.styleLibrary.search, {
      organizationId: team,
      limit: 99,
    });
    expect(all.entries).toHaveLength(20);
  });

  test("the detail says what fills an effect, and why one can't be previewed", async () => {
    const { team, maya, stranger } = await setUp();
    const detail = (id: string) =>
      maya.as.query(api.style.styleLibrary.detail, { organizationId: team, id });
    const third = await detail("builtin:piece/lower_third");
    expect(third).toMatchObject({ can_preview: true, name: expect.any(String) });
    expect(third?.no_preview_reason).toBeUndefined();
    const look = await detail("builtin:caption_look/highlight");
    expect(look?.can_preview).toBe(false);
    expect(look?.no_preview_reason).toMatch(/not ready yet/);
    expect(await detail("builtin:piece/nothing")).toBeNull();
    await expect(
      stranger.as.query(api.style.styleLibrary.search, { organizationId: team }),
    ).rejects.toThrow("You are not on this team.");
  });
});

describe("effects the agent drafts", () => {
  const HTML =
    '<style>.t{animation:in .4s both}@keyframes in{from{opacity:0}}</style><div class="t">{{title}}</div>';
  const written = (organizationId: string, over: Record<string, unknown> = {}) => ({
    organizationId,
    kind: "piece" as const,
    name: "Price Tag",
    summary: "A price on a tag.",
    whenToUse: "When a price is said.",
    block: { html: HTML, fields: [{ name: "title", kind: "text", default: "$49" }] },
    ...over,
  });

  test("wait as drafts until a team owner or admin approves them", async () => {
    const { team, maya, olu } = await setUp();
    const { id } = await olu.as.mutation(api.style.styleLibrary.draft, written(team));
    const shown = await maya.as.query(api.style.styleLibrary.get, { organizationId: team, id });
    expect(shown).toMatchObject({ status: "draft", owner: { level: "team" } });
    // Search leaves drafts out, so the agent never suggests one.
    const found = await maya.as.query(api.style.styleLibrary.search, {
      organizationId: team,
      query: "price tag",
    });
    expect(found.entries.some((one) => one.id === id)).toBe(false);

    await expect(
      olu.as.mutation(api.style.styleLibrary.approve, { organizationId: team, id }),
    ).rejects.toThrow("Only a team owner or admin");
    expect(await olu.as.query(api.style.styleLibrary.canApprove, { organizationId: team })).toBe(
      false,
    );
    expect(await maya.as.query(api.style.styleLibrary.canApprove, { organizationId: team })).toBe(
      true,
    );
    await maya.as.mutation(api.style.styleLibrary.approve, { organizationId: team, id });
    expect(
      await olu.as.query(api.style.styleLibrary.get, { organizationId: team, id }),
    ).toMatchObject({
      status: "approved",
    });
    const again = await maya.as.query(api.style.styleLibrary.search, {
      organizationId: team,
      query: "price tag",
    });
    expect(again.entries[0]?.id).toBe(id);
  });

  test("a draft for one person is theirs to approve or delete, and no one else's to see", async () => {
    const { team, maya, olu } = await setUp();
    const { id } = await olu.as.mutation(
      api.style.styleLibrary.draft,
      written(team, { for: "me" }),
    );
    expect(
      await maya.as.query(api.style.styleLibrary.get, { organizationId: team, id }),
    ).toBeNull();
    await olu.as.mutation(api.style.styleLibrary.approve, { organizationId: team, id });
    expect(
      await olu.as.query(api.style.styleLibrary.get, { organizationId: team, id }),
    ).toMatchObject({
      status: "approved",
      owner: { level: "profile" },
    });

    const second = await olu.as.mutation(
      api.style.styleLibrary.draft,
      written(team, { for: "me" }),
    );
    await olu.as.mutation(api.style.styleLibrary.discard, { organizationId: team, id: second.id });
    expect(
      await olu.as.query(api.style.styleLibrary.get, { organizationId: team, id: second.id }),
    ).toBeNull();
  });

  test("refuse a block that runs a script, and people outside the team", async () => {
    const { team, maya, stranger } = await setUp();
    await expect(
      maya.as.mutation(
        api.style.styleLibrary.draft,
        written(team, { block: { html: `${HTML}<script>x()</script>`, fields: [] } }),
      ),
    ).rejects.toThrow("no scripts");
    await expect(stranger.as.mutation(api.style.styleLibrary.draft, written(team))).rejects.toThrow(
      "You are not on this team.",
    );
    const { id } = await maya.as.mutation(api.style.styleLibrary.draft, written(team));
    await expect(
      stranger.as.mutation(api.style.styleLibrary.discard, { organizationId: team, id }),
    ).rejects.toThrow();
  });
});
