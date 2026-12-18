import { afterEach, describe, expect, test, vi } from "vitest";
import { api } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { encryptSecret } from "../lib/crypto";

import { addPerson, addTeam, backend } from "../test.setup";
import { startRun } from "../lib/runStart";

/** A .cube table of `side` points a side that leaves colours as they are. */
function cube(side = 2) {
  const lines = ['TITLE "Teal"', `LUT_3D_SIZE ${side}`];
  const steps = Array.from({ length: side }, (_, i) => (i / (side - 1)).toFixed(6));
  for (const b of steps) for (const g of steps) for (const r of steps) lines.push(`${r} ${g} ${b}`);
  return `${lines.join("\n")}\n`;
}

async function setUp() {
  const t = backend();
  const team = await addTeam(t, "Salt House");
  const ines = await addPerson(t, "Ines Duarte", [team], "owner");
  const maya = await addPerson(t, "Maya Ortiz", [team]);
  const store = (text: string) => t.run(async (ctx) => ctx.storage.store(new Blob([text])));
  const stored = (file: Id<"_storage">) =>
    t.run(async (ctx) => Boolean(await ctx.db.system.get(file)));
  return { t, team, ines, maya, store, stored };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("adding your own LUT as a look", () => {
  test("a .cube file becomes a saved look that grades with it", async () => {
    const { t, team, ines, store, stored } = await setUp();
    const file = await store(cube(3));
    await expect(
      ines.as.action(api.style.lookLuts.add, { organizationId: team, file, name: "  Teal Film " }),
    ).resolves.toEqual({ name: "Teal Film" });
    const look = await t.run(async (ctx) => ctx.db.query("teamLooks").first());
    expect(look?.name).toBe("Teal Film");
    expect(look?.lutFile).toBe(file);
    expect(look?.frame.lut).toMatch(/^https:\/\/.+\/api\/storage\//);
    expect(await stored(file)).toBe(true);
    const shown = await ines.as.query(api.style.looks.list, { organizationId: team });
    expect(shown.looks[0]).toMatchObject({ name: "Teal Film", lut: true });
    expect(shown.looks[0].summary).toBe("Vertical, cut to fill the frame, graded with your LUT");
  });

  test("a file that is not a .cube LUT is refused in plain words and deleted", async () => {
    const { team, ines, store, stored } = await setUp();
    for (const [text, words] of [
      ["just some notes", "It is not a .cube LUT."],
      ["LUT_3D_SIZE 2\n0 0 0\n", "Some of its colours are missing."],
      ["LUT_1D_SIZE 4\n", "1D"],
    ] as const) {
      const file = await store(text);
      await expect(
        ines.as.action(api.style.lookLuts.add, { organizationId: team, file, name: "Bad" }),
      ).rejects.toThrow(words);
      expect(await stored(file)).toBe(false);
    }
  });

  test("a taken name is refused and the file goes; only owners and admins add one", async () => {
    const { team, ines, maya, store, stored } = await setUp();
    await ines.as.action(api.style.lookLuts.add, {
      organizationId: team,
      file: await store(cube()),
      name: "Teal",
    });
    const again = await store(cube());
    await expect(
      ines.as.action(api.style.lookLuts.add, { organizationId: team, file: again, name: "teal" }),
    ).rejects.toThrow(/There is already a look called .*teal/);
    expect(await stored(again)).toBe(false);
    await expect(
      maya.as.mutation(api.style.lookLuts.uploadUrl, { organizationId: team }),
    ).rejects.toThrow("Only a team owner or admin can do this.");
    await expect(
      maya.as.action(api.style.lookLuts.add, {
        organizationId: team,
        file: await store(cube()),
        name: "Mine",
      }),
    ).rejects.toThrow("Only a team owner or admin can do this.");
  });

  test("removing the look deletes its file", async () => {
    const { t, team, ines, store, stored } = await setUp();
    const file = await store(cube());
    await ines.as.action(api.style.lookLuts.add, { organizationId: team, file, name: "Teal" });
    const look = (await t.run(async (ctx) => ctx.db.query("teamLooks").first()))!;
    await ines.as.mutation(api.style.looks.remove, { organizationId: team, lookId: look._id });
    expect(await stored(file)).toBe(false);
  });

  test("Match A Saved Look grades with the LUT in a run", async () => {
    process.env.CONNECTIONS_SECRET ??= "a-test-secret-that-is-long-enough-1234";
    vi.useFakeTimers();
    const sent: { url: string; body: Record<string, unknown> }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const body = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
        sent.push({ url: String(input), body });
        return new Response(
          JSON.stringify({
            code: 200,
            response: [{ file_url: "https://files.example/out/teal.mp4" }],
          }),
          { status: 200 },
        );
      }),
    );
    const { t, team, ines, store } = await setUp();
    await ines.as.action(api.style.lookLuts.add, {
      organizationId: team,
      file: await store(cube()),
      name: "Teal",
    });
    const link = (await t.run(async (ctx) => ctx.db.query("teamLooks").first()))!.frame.lut!;
    const apiKeyCipher = await encryptSecret("toolkit-key");
    const automationId = await t.run(async (ctx) => {
      await ctx.db.insert("toolkitConnections", {
        organizationId: team,
        baseUrl: "https://toolkit.example",
        apiKeyCipher,
        apiKeyHint: "abcd",
        status: "ok",
        buildNumber: null,
        lastCheckedAt: 0,
        lastError: null,
        createdBy: ines.id,
        storage: { bucket: "media", endpoint: null, publicUrl: null },
      });
      return await ctx.db.insert("automations", {
        organizationId: team,
        name: "Teal it",
        enabled: true,
        trigger: { kind: "webhook" },
        nodes: [
          {
            id: "look",
            kind: "step",
            stepId: "recipe-saved-look",
            input: { look: "Teal", shape: "square" },
            position: { x: 0, y: 0 },
          },
        ] as never,
        edges: [],
        hookToken: "token",
        nextRunAt: null,
        createdBy: ines.id,
        updatedAt: Date.now(),
      });
    });
    await t.run(async (ctx) => {
      const automation = (await ctx.db.get(automationId))!;
      const started = await startRun(
        ctx,
        automation,
        "webhook",
        { file_url: "https://files.example/in.mp4" },
        ines.id,
      );
      if (!started.ok) throw new Error(started.message);
    });
    for (let second = 0; second < 30; second++) {
      vi.advanceTimersByTime(1000);
      await t.finishInProgressScheduledFunctions();
    }
    const compose = sent.find((one) => one.url.endsWith("/v1/ffmpeg/compose"))!;
    expect((compose.body.filters as { filter: string }[])[0].filter).toBe(
      `[0:v]scale=1080:1080:force_original_aspect_ratio=increase,crop=1080:1080,lut3d='${link}',setsar=1,format=yuv420p[v]`,
    );
  });
});
