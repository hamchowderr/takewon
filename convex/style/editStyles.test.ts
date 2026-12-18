import { CLEANUP_DEFAULTS } from "@takewon/automation-core";
import { describe, expect, test } from "vitest";
import type { Id } from "../_generated/dataModel";
import { api, internal } from "../_generated/api";

import { addPerson, addTeam, backend } from "../test.setup";
import { startRun } from "../lib/runStart";

const at = { x: 0, y: 0 };

/** Edit In A Style, then cut, motion, captions and music, one after another. */
function styledNodes(style: string, strength = "normal", cleanup: Record<string, unknown> = {}) {
  return {
    nodes: [
      { id: "style", kind: "edit-style", input: { style, strength }, position: at },
      {
        id: "cleanup",
        kind: "cleanup",
        input: { cutPausesOver: CLEANUP_DEFAULTS.cutPausesOver, ...cleanup },
        position: at,
      },
      { id: "motion", kind: "motion", input: { style: "team" }, position: at },
      { id: "captions", kind: "step", stepId: "video-caption", input: {}, position: at },
      { id: "music", kind: "step", stepId: "recipe-background-music", input: {}, position: at },
    ],
    edges: [
      { id: "a", source: "style", target: "cleanup" },
      { id: "b", source: "cleanup", target: "motion" },
      { id: "c", source: "motion", target: "captions" },
      { id: "d", source: "captions", target: "music" },
    ],
  };
}

async function setUp() {
  const t = backend();
  const team = await addTeam(t, "Example Studio");
  const other = await addTeam(t, "Pine Studio");
  const maya = await addPerson(t, "Maya Ortiz", [team], "owner");
  const add = (organizationId: string, graph: ReturnType<typeof styledNodes>) =>
    t.run((ctx) =>
      ctx.db.insert("automations", {
        organizationId,
        name: "Styled Talk",
        enabled: true,
        trigger: { kind: "webhook" } as never,
        nodes: graph.nodes as never,
        edges: graph.edges,
        hookToken: `token-${Math.random()}`,
        nextRunAt: null,
        createdBy: maya.id,
        updatedAt: 0,
      }),
    );
  const start = (automationId: Id<"automations">, uploadId?: Id<"uploads">) =>
    t.run(async (ctx) => {
      const automation = (await ctx.db.get(automationId))!;
      const started = await startRun(
        ctx,
        automation,
        "webhook",
        {
          file_url: "https://files.example/talk.mp4",
          ...(uploadId ? { upload_id: uploadId } : {}),
        },
        maya.id,
      );
      if (!started.ok) throw new Error(started.message);
      return (await ctx.db.get(started.runId))!;
    });
  return { t, team, other, maya, add, start };
}

const nodeOf = (run: { nodes: { id: string }[] }, id: string) =>
  run.nodes.find((node) => node.id === id) as unknown as {
    input: Record<string, unknown>;
    off?: boolean;
  };

describe("a run with an Edit In A Style step", () => {
  test("lays Takewon's own style onto the steps after it and keeps which one it used", async () => {
    const { team, add, start } = await setUp();
    const run = await start(await add(team, styledNodes("builtin:edit_style/boardroom")));
    expect(nodeOf(run, "cleanup").input).toMatchObject({ cutPausesOver: 0.5, leavePause: 0.2 });
    expect(nodeOf(run, "motion").input).toMatchObject({ style: "business-numbers", behind: true });
    expect(nodeOf(run, "captions").input.caption_style).toBe("Clean");
    // Boardroom has music, but the team's brand kit has none, so the music step is off.
    expect(nodeOf(run, "music").off).toBe(true);
    expect(run.editStyles).toEqual([
      {
        nodeId: "style",
        id: "builtin:edit_style/boardroom",
        name: "Boardroom",
        version: 1,
        strength: "normal",
      },
    ]);
  });

  test("leaves a setting changed by hand, and Strong cuts tighter", async () => {
    const { team, add, start } = await setUp();
    const run = await start(
      await add(team, styledNodes("builtin:edit_style/boardroom", "strong", { leavePause: 0.5 })),
    );
    expect(nodeOf(run, "cleanup").input).toMatchObject({ cutPausesOver: 0.35, leavePause: 0.5 });
  });

  test("turns off the parts a style leaves out", async () => {
    const { team, add, start } = await setUp();
    const run = await start(await add(team, styledNodes("builtin:edit_style/bare-take")));
    expect(nodeOf(run, "motion").off).toBe(true);
    expect(nodeOf(run, "captions").off).toBe(true);
    expect(nodeOf(run, "cleanup").off).toBeFalsy();
  });

  test("uses a style the team saved, but never another team's", async () => {
    const { t, team, other, add, start, maya } = await setUp();
    const saved = (organizationId: string) =>
      t.run((ctx) =>
        ctx.db.insert("styleEntries", {
          organizationId,
          level: "team",
          kind: "edit_style",
          name: "Our Talk",
          summary: "Our own talk style.",
          whenToUse: "Our talks.",
          whenNotTo: "",
          tags: ["talk"],
          status: "approved",
          version: 3,
          body: {
            items: [
              { role: "cut", settings: { cutPausesOver: 0.4, leavePause: 0.1, retakes: true } },
              { role: "captions", settings: { captionStyle: "Karaoke" } },
            ],
          },
          createdBy: maya.id,
          updatedAt: 0,
        }),
      );
    const ours = await saved(team);
    const theirs = await saved(other);

    const run = await start(await add(team, styledNodes(`saved:${ours}`)));
    expect(nodeOf(run, "cleanup").input).toMatchObject({ cutPausesOver: 0.4, leavePause: 0.1 });
    expect(nodeOf(run, "captions").input.caption_style).toBe("Karaoke");
    expect(nodeOf(run, "motion").off).toBe(true);
    expect(run.editStyles?.[0]).toMatchObject({ name: "Our Talk", version: 3 });

    const refused = await start(await add(team, styledNodes(`saved:${theirs}`)));
    expect(refused.editStyles).toBeUndefined();
    expect(nodeOf(refused, "captions").input.caption_style).toBeUndefined();
  });
});

describe("the team's default edit style", () => {
  test("is used by a step that picks none, at the team's strength unless the step sets one", async () => {
    const { team, maya, add, start } = await setUp();
    await maya.as.mutation(api.style.editStyleDefault.set, {
      organizationId: team,
      style: "builtin:edit_style/boardroom",
      strength: "strong",
    });
    expect(await maya.as.query(api.style.editStyleDefault.get, { organizationId: team })).toEqual({
      style: { id: "builtin:edit_style/boardroom", name: "Boardroom", strength: "strong" },
      canEdit: true,
    });

    const graph = styledNodes("");
    graph.nodes[0]!.input = {};
    const run = await start(await add(team, graph));
    expect(nodeOf(run, "cleanup").input).toMatchObject({ cutPausesOver: 0.35 });
    expect(run.editStyles?.[0]).toMatchObject({ name: "Boardroom", strength: "strong" });

    const light = await start(await add(team, styledNodes("", "light")));
    expect(light.editStyles?.[0]).toMatchObject({ name: "Boardroom", strength: "light" });

    // A step's own style always wins over the default.
    const own = await start(await add(team, styledNodes("builtin:edit_style/bare-take")));
    expect(own.editStyles?.[0]).toMatchObject({ name: "Bare Take", strength: "normal" });
  });

  test("can be cleared, and only owners and admins set it, to a style the team has", async () => {
    const { t, team, maya, add, start } = await setUp();
    const sam = await addPerson(t, "Sam Reid", [team], "member");
    await expect(
      sam.as.mutation(api.style.editStyleDefault.set, {
        organizationId: team,
        style: "builtin:edit_style/keynote",
      }),
    ).rejects.toThrow();
    await expect(
      maya.as.mutation(api.style.editStyleDefault.set, {
        organizationId: team,
        style: "saved:nope",
      }),
    ).rejects.toThrow(/not in your library/);

    await maya.as.mutation(api.style.editStyleDefault.set, {
      organizationId: team,
      style: "builtin:edit_style/keynote",
    });
    await maya.as.mutation(api.style.editStyleDefault.set, { organizationId: team, style: null });
    expect(await sam.as.query(api.style.editStyleDefault.get, { organizationId: team })).toEqual({
      style: null,
      canEdit: false,
    });
    const run = await start(await add(team, styledNodes("")));
    expect(run.editStyles).toBeUndefined();
  });
});

describe("the edit style picked for an upload", () => {
  const record = (
    t: ReturnType<typeof backend>,
    organizationId: string,
    createdBy: string,
    editStyle?: { id: string; strength: "light" | "normal" | "strong" },
  ) =>
    t.mutation(internal.library.storage.recordUpload, {
      organizationId,
      key: `Uploads/talk-${Math.random()}.mp4`,
      fileName: "talk.mp4",
      contentType: "video/mp4",
      size: 5000,
      createdBy,
      ...(editStyle ? { editStyle } : {}),
    });

  test("comes before the team's default, and after a style the step picks", async () => {
    const { t, team, maya, add, start } = await setUp();
    await maya.as.mutation(api.style.editStyleDefault.set, {
      organizationId: team,
      style: "builtin:edit_style/boardroom",
    });
    const upload = await record(t, team, maya.id, {
      id: "builtin:edit_style/rapid-fire",
      strength: "light",
    });
    const graph = styledNodes("");
    graph.nodes[0]!.input = {};
    const styled = await start(await add(team, graph), upload);
    expect(styled.editStyles?.[0]).toMatchObject({ name: "Rapid Fire", strength: "light" });

    // The step's own strength still counts with the upload's style.
    const strong = await start(await add(team, styledNodes("", "strong")), upload);
    expect(strong.editStyles?.[0]).toMatchObject({ name: "Rapid Fire", strength: "strong" });

    const own = await start(await add(team, styledNodes("builtin:edit_style/bare-take")), upload);
    expect(own.editStyles?.[0]).toMatchObject({ name: "Bare Take" });

    // An upload with no style picked uses the team's default.
    const plain = await record(t, team, maya.id);
    const teams = await start(await add(team, styledNodes("")), plain);
    expect(teams.editStyles?.[0]).toMatchObject({ name: "Boardroom" });
  });

  test("must be a style in the team's library", async () => {
    const { t, team, maya } = await setUp();
    await expect(
      record(t, team, maya.id, { id: "saved:nope", strength: "normal" }),
    ).rejects.toThrow(/not in your library/);
    await expect(
      record(t, team, maya.id, { id: "builtin:piece/lower_third", strength: "normal" }),
    ).rejects.toThrow(/not in your library/);
  });
});

describe("an edit style described in words", () => {
  const described = (organizationId: string, over: Record<string, unknown> = {}) => ({
    organizationId,
    name: "Quiet Morning",
    summary: "Gentle cuts, the team's yellow captions, calm graphics and a warm grade.",
    whenToUse: "Slow sit-down videos.",
    filmed: "Sit-down",
    pace: "gentle" as const,
    captions: "big yellow",
    graphics: "calm-creator",
    grade: { warmth: 0.3 },
    sounds: "off" as const,
    music: true,
    ...over,
  });

  test("is a draft the run leaves alone until it is approved, then runs like a built-in", async () => {
    const { t, team, maya, add, start } = await setUp();
    await t.run((ctx) =>
      ctx.db.insert("teamSettings", {
        organizationId: team,
        maxParallelJobs: 3,
        captions: {
          fixes: [],
          styles: [{ name: "Big Yellow", look: { style: "highlight", word_color: "#FFDD00" } }],
          byShape: {},
        },
      }),
    );
    const { id } = await maya.as.mutation(api.style.styleLibrary.draftEditStyle, described(team));
    const entry = await maya.as.query(api.style.styleLibrary.get, { organizationId: team, id });
    expect(entry).toMatchObject({ kind: "edit_style", status: "draft", owner: { level: "team" } });

    const automation = await add(team, styledNodes(id));
    expect((await start(automation)).editStyles).toBeUndefined();

    await maya.as.mutation(api.style.styleLibrary.approve, { organizationId: team, id });
    const run = await start(automation);
    expect(nodeOf(run, "cleanup").input).toMatchObject({ cutPausesOver: 1, leavePause: 0.4 });
    expect(nodeOf(run, "captions").input.caption_style).toBe("Big Yellow");
    expect(nodeOf(run, "motion").input).toMatchObject({ style: "calm-creator" });
    expect(run.editStyles?.[0]).toMatchObject({ id, name: "Quiet Morning" });
  });

  test("is refused when it names a caption style or motion style the team doesn't have", async () => {
    const { team, other, maya } = await setUp();
    await expect(
      maya.as.mutation(api.style.styleLibrary.draftEditStyle, described(team)),
    ).rejects.toThrow("is not a caption style");
    await expect(
      maya.as.mutation(
        api.style.styleLibrary.draftEditStyle,
        described(team, { captions: "Karaoke", graphics: "spinning-cube" }),
      ),
    ).rejects.toThrow("not a motion style");
    await expect(
      maya.as.mutation(
        api.style.styleLibrary.draftEditStyle,
        described(other, { captions: "team" }),
      ),
    ).rejects.toThrow("You are not on this team.");
  });
});
