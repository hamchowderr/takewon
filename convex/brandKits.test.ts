import { describe, expect, test } from "vitest";

import { api, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { brandOfKit, resolveBrandKit, stackKits } from "./lib/brandKits";
import { brandAndMusicOf } from "./lib/queue";
import { addPerson, addTeam, backend } from "./test.setup";

const ref = (id: Id<"uploads">) => `upload:${id}`;

async function agency() {
  const t = backend();
  const team = await addTeam(t, "Salt House");
  const owner = await addPerson(t, "Maya Ortiz", [team], "owner");
  const member = await addPerson(t, "Dev Patel", [team], "member");
  const otherTeam = await addTeam(t, "Other Team");
  const outsider = await addPerson(t, "Someone Else", [otherTeam], "owner");
  const upload = (fileName: string, contentType: string, organizationId = team) =>
    t.run((ctx) =>
      ctx.db.insert("uploads", {
        organizationId,
        key: `uploads/${fileName}`,
        fileName,
        contentType,
        size: 1000,
        status: "ready",
        createdBy: owner.id,
      }),
    );
  const client = await member.as.mutation(api.clients.create, {
    organizationId: team,
    name: "Example Studio",
  });
  return { t, team, owner, member, otherTeam, outsider, upload, client };
}

describe("stacking a client's kit on its team's", () => {
  test("each setting the client sets wins; the rest come from the team, and say so", () => {
    const finished = stackKits(
      {
        logos: { full: "upload:team-logo", watermark: "upload:team-mark" },
        colors: { primary: "#112233", accent: "#445566", extra: ["#ABCDEF"] },
        fonts: { heading: "Team Heading", body: "Team Body" },
        intro: "upload:team-intro",
        music: [{ name: "Team song", file: "upload:team-song" }],
      },
      { logos: { full: "upload:client-logo" }, colors: { primary: "#FF0000" } },
    );
    expect(finished.kit).toEqual({
      logos: { full: "upload:client-logo", watermark: "upload:team-mark" },
      colors: { primary: "#FF0000", accent: "#445566", extra: ["#ABCDEF"] },
      fonts: { heading: "Team Heading", body: "Team Body" },
      intro: "upload:team-intro",
      music: [{ name: "Team song", file: "upload:team-song" }],
    });
    expect(finished.sources).toMatchObject({
      "logos.full": "client",
      "logos.watermark": "team",
      "colors.primary": "client",
      "colors.accent": "team",
      "fonts.heading": "team",
      intro: "team",
      music: "team",
    });
  });

  test("a client's music replaces the team's library whole", () => {
    const finished = stackKits(
      {
        music: [
          { name: "A", file: "upload:a" },
          { name: "B", file: "upload:b" },
        ],
      },
      { music: [{ name: "C", file: "upload:c" }] },
    );
    expect(finished.music).toEqual([{ name: "C", file: "upload:c" }]);
    expect(finished.sources.music).toBe("client");
  });

  test("steps get the logo, main colour and heading font, falling back to the icon and body", () => {
    expect(
      brandOfKit({
        logos: { mark: "upload:icon" },
        colors: { primary: "#FFCC00" },
        fonts: { body: "Body Only" },
        outro: "upload:outro",
        music: [{ name: "First", file: "upload:first" }],
      }),
    ).toEqual({
      logo: "upload:icon",
      color: "#FFCC00",
      font: "Body Only",
      outro: "upload:outro",
      music: "upload:first",
    });
  });
});

describe("the Brand page", () => {
  test("owners save the team's kit; members can't, but can save a client's", async () => {
    const { team, owner, member, client, upload } = await agency();
    const logo = await upload("logo.png", "image/png");
    const light = await upload("logo-light.png", "image/png");
    await owner.as.mutation(api.brandKits.save, {
      organizationId: team,
      kit: {
        logos: { full: ref(logo), light: ref(light) },
        colors: { primary: "#112233", text: "#FFFFFF", extra: ["#00FF00"] },
        fonts: { heading: "Archivo", body: "Geist" },
      },
    });
    await expect(
      member.as.mutation(api.brandKits.save, {
        organizationId: team,
        kit: { colors: { primary: "#000000" } },
      }),
    ).rejects.toThrow(/owner or admin/);
    await member.as.mutation(api.brandKits.save, {
      organizationId: team,
      clientId: client,
      kit: { colors: { primary: "#FF0000" }, fonts: { heading: "  " } },
    });

    const page = await member.as.query(api.brandKits.get, {
      organizationId: team,
      clientId: client,
    });
    expect(page?.own).toEqual({ colors: { primary: "#FF0000" } });
    expect(page?.finished.colors).toEqual({
      primary: "#FF0000",
      text: "#FFFFFF",
      extra: ["#00FF00"],
    });
    expect(page?.finished.logos?.light).toBe(ref(light));
    expect(page?.sources["colors.primary"]).toBe("client");
    expect(page?.sources["fonts.heading"]).toBe("team");
    expect(page?.canEdit).toBe(true);

    const list = await member.as.query(api.brandKits.list, { organizationId: team });
    expect(list.canEditTeam).toBe(false);
    expect(list.team).toMatchObject({ name: "Salt House", logo: ref(logo), heading: "Archivo" });
    expect(list.clients).toEqual([
      expect.objectContaining({
        name: "Example Studio",
        logo: ref(logo),
        colors: ["#FF0000", "#FFFFFF"],
        filled: 1,
      }),
    ]);
  });

  test("bad values are refused in plain words, naming the setting", async () => {
    const { team, owner, otherTeam, upload } = await agency();
    await expect(
      owner.as.mutation(api.brandKits.save, {
        organizationId: team,
        kit: { colors: { accent: "red-ish" } },
      }),
    ).rejects.toThrow(/accent colour/);
    await expect(
      owner.as.mutation(api.brandKits.save, {
        organizationId: team,
        kit: { colors: { extra: ["#111111", "#222222", "#333333", "#444444", "#555555"] } },
      }),
    ).rejects.toThrow(/up to 4/);
    // Someone else's upload is not one of this team's files.
    const theirs = await upload("their-logo.png", "image/png", otherTeam);
    await expect(
      owner.as.mutation(api.brandKits.save, {
        organizationId: team,
        kit: { logos: { dark: ref(theirs) } },
      }),
    ).rejects.toThrow(/dark logo/);
  });

  test("another team sees nothing and changes nothing", async () => {
    const { team, outsider, client } = await agency();
    await expect(outsider.as.query(api.brandKits.list, { organizationId: team })).rejects.toThrow();
    await expect(
      outsider.as.mutation(api.brandKits.save, {
        organizationId: team,
        clientId: client,
        kit: {},
      }),
    ).rejects.toThrow();
  });

  test("a client of another team can't be read or saved through this team", async () => {
    const { team, owner, otherTeam, outsider } = await agency();
    const theirs = await outsider.as.mutation(api.clients.create, {
      organizationId: otherTeam,
      name: "Their client",
    });
    expect(
      await owner.as.query(api.brandKits.get, { organizationId: team, clientId: theirs }),
    ).toBeNull();
    await expect(
      owner.as.mutation(api.brandKits.save, { organizationId: team, clientId: theirs, kit: {} }),
    ).rejects.toThrow(/gone/);
  });
});

describe("the brand teams kept before there were kits", () => {
  test("is read until the first save, which keeps it and adds the rest", async () => {
    const { t, team, owner } = await agency();
    await t.run((ctx) =>
      ctx.db.insert("teamSettings", {
        organizationId: team,
        maxParallelJobs: 3,
        brand: { color: "#ABCDEF", font: "Old Font", music: "https://example.com/old.mp3" },
      }),
    );
    expect(await t.run((ctx) => brandAndMusicOf(ctx, team))).toEqual({
      brand: { color: "#ABCDEF", font: "Old Font", music: "https://example.com/old.mp3" },
      music: [{ name: "Background music", file: "https://example.com/old.mp3" }],
    });
    const page = await owner.as.query(api.brandKits.get, { organizationId: team });
    await owner.as.mutation(api.brandKits.save, {
      organizationId: team,
      kit: { ...page!.own, colors: { ...page!.own.colors, accent: "#000000" } },
    });
    const finished = await t.run((ctx) => resolveBrandKit(ctx, { organizationId: team }));
    expect(finished.kit).toEqual({
      colors: { primary: "#ABCDEF", accent: "#000000" },
      fonts: { heading: "Old Font" },
      music: [{ name: "Background music", file: "https://example.com/old.mp3" }],
    });
  });

  test("the old brand form still saves into the kit and keeps its other parts", async () => {
    const { t, team, owner } = await agency();
    await owner.as.mutation(api.brandKits.save, {
      organizationId: team,
      kit: { colors: { primary: "#111111", accent: "#222222" }, fonts: { body: "Geist" } },
    });
    await owner.as.mutation(api.teamSettings.setBrand, {
      organizationId: team,
      brand: { color: "#333333", font: "Archivo" },
    });
    const finished = await t.run((ctx) => resolveBrandKit(ctx, { organizationId: team }));
    expect(finished.kit).toEqual({
      colors: { primary: "#333333", accent: "#222222" },
      fonts: { heading: "Archivo", body: "Geist" },
    });
  });

  test("copying old brands makes kit rows once, and leaves teams with nothing alone", async () => {
    const { t, team, client } = await agency();
    const empty = await addTeam(t, "Empty Team");
    await t.run(async (ctx) => {
      await ctx.db.insert("teamSettings", {
        organizationId: team,
        maxParallelJobs: 3,
        brand: { logo: "https://example.com/logo.png" },
      });
      await ctx.db.insert("teamSettings", { organizationId: empty, maxParallelJobs: 3 });
      await ctx.db.patch(client, { brand: { color: "#FF0000" } });
    });
    const teams = await t.mutation(internal.brandKits.copyOldBrands, { table: "teamSettings" });
    const clients = await t.mutation(internal.brandKits.copyOldBrands, { table: "clients" });
    expect([teams.copied, clients.copied]).toEqual([1, 1]);
    expect((await t.mutation(internal.brandKits.copyOldBrands, { table: "clients" })).copied).toBe(
      0,
    );
    const rows = await t.run((ctx) => ctx.db.query("brandKits").collect());
    expect(rows.map((row) => row.kit)).toEqual(
      expect.arrayContaining([
        { logos: { full: "https://example.com/logo.png" } },
        { colors: { primary: "#FF0000" } },
      ]),
    );
  });

  test("deleting a client deletes its kit", async () => {
    const { t, team, owner, client } = await agency();
    await owner.as.mutation(api.brandKits.save, {
      organizationId: team,
      clientId: client,
      kit: { colors: { primary: "#FF0000" } },
    });
    await owner.as.mutation(api.clients.remove, { clientId: client });
    expect(await t.run((ctx) => ctx.db.query("brandKits").collect())).toEqual([]);
  });
});
