import { describe, expect, test } from "vitest";

import { api } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import { resolveBrandKit } from "../lib/brandKits";
import { motionSetupForWork } from "../lib/motion";
import { brandOf } from "../lib/queue";

import { addPerson, addTeam, backend } from "../test.setup";
import { startRun } from "../lib/runStart";

const ref = (id: Id<"uploads">) => `upload:${id}`;

async function team() {
  const t = backend();
  const salt = await addTeam(t, "Salt House");
  const maya = await addPerson(t, "Maya Ortiz", [salt], "owner");
  const dev = await addPerson(t, "Dev Patel", [salt], "member");
  const other = await addTeam(t, "Other Team");
  const outsider = await addPerson(t, "Someone Else", [other], "owner");
  await maya.as.mutation(api.style.brandKits.save, {
    organizationId: salt,
    kit: { colors: { primary: "#112233" }, fonts: { heading: "Team Heading" } },
  });
  const upload = (fileName: string, by: string, more: Partial<Doc<"uploads">> = {}) =>
    t.run((ctx) =>
      ctx.db.insert("uploads", {
        organizationId: salt,
        key: `uploads/${fileName}`,
        fileName,
        contentType: fileName.endsWith(".png") ? "image/png" : "video/mp4",
        size: 1000,
        status: "ready",
        createdBy: by,
        ...more,
      }),
    );
  return { t, salt, maya, dev, other, outsider, upload };
}

const automationOn = (t: ReturnType<typeof backend>, organizationId: string, by: string) =>
  t.run((ctx) =>
    ctx.db.insert("automations", {
      organizationId,
      name: "Weekly shorts",
      enabled: false,
      trigger: { kind: "manual" },
      nodes: [],
      edges: [],
      hookToken: "token",
      nextRunAt: null,
      createdBy: by,
      updatedAt: Date.now(),
    }),
  );

/** Starts one run of the automation with a single captions step, as the trigger says. */
async function runOf(
  t: ReturnType<typeof backend>,
  automationId: Id<"automations">,
  trigger: Record<string, unknown> = {},
) {
  const runId = await t.run(async (ctx) => {
    const automation = {
      ...(await ctx.db.get(automationId))!,
      nodes: [
        {
          id: "caps",
          kind: "step" as const,
          stepId: "video-caption",
          input: {},
          position: { x: 0, y: 0 },
        },
      ],
    };
    const started = await startRun(ctx, automation, "manual", trigger, automation.createdBy);
    if (!started.ok) throw new Error(started.message);
    return started.runId;
  });
  return (await t.run((ctx) => ctx.db.get(runId)))!;
}

describe("a person's own kit", () => {
  test("anyone on the team saves their own; it holds only what is different", async () => {
    const { t, salt, maya, dev, upload } = await team();
    const headshot = await upload("dev.png", dev.id);
    await dev.as.mutation(api.style.brandKits.save, {
      organizationId: salt,
      mine: true,
      kit: {
        colors: { primary: "#FF0000" },
        person: { name: "  Dev   Patel ", title: "Host", headshot: ref(headshot) },
      },
    });
    const mine = await dev.as.query(api.style.brandKits.get, { organizationId: salt, mine: true });
    expect(mine).toMatchObject({
      name: "My",
      mine: true,
      canEdit: true,
      own: {
        colors: { primary: "#FF0000" },
        person: { name: "Dev Patel", title: "Host", headshot: ref(headshot) },
      },
      finished: { colors: { primary: "#FF0000" }, fonts: { heading: "Team Heading" } },
      sources: { "colors.primary": "person", "fonts.heading": "team" },
      onCamera: { name: "Dev Patel", title: "Host", headshot: ref(headshot) },
    });
    // The team's kit is untouched, and Maya's own kit is still empty.
    const teamKit = await maya.as.query(api.style.brandKits.get, { organizationId: salt });
    expect(teamKit?.own).toEqual({
      colors: { primary: "#112233" },
      fonts: { heading: "Team Heading" },
    });
    const hers = await maya.as.query(api.style.brandKits.get, { organizationId: salt, mine: true });
    expect(hers?.own).toEqual({});
    const listed = await dev.as.query(api.style.brandKits.list, { organizationId: salt });
    expect(listed.mine).toMatchObject({ colors: ["#FF0000"], heading: "Team Heading", filled: 4 });
    expect(await t.run((ctx) => ctx.db.query("brandKits").collect())).toHaveLength(2);
  });

  test("with nothing in it, lower thirds use the account name and profile title", async () => {
    const { salt, maya } = await team();
    await maya.as.mutation(api.team.profiles.update, { title: "Producer" });
    const mine = await maya.as.query(api.style.brandKits.get, { organizationId: salt, mine: true });
    expect(mine?.onCamera).toEqual({ name: "Maya Ortiz", title: "Producer", headshot: null });
  });

  test("who someone is on camera is kept only in their own kit", async () => {
    const { salt, maya } = await team();
    await maya.as.mutation(api.style.brandKits.save, {
      organizationId: salt,
      kit: { colors: { primary: "#112233" }, person: { name: "Not kept" } },
    });
    const teamKit = await maya.as.query(api.style.brandKits.get, { organizationId: salt });
    expect(teamKit?.own).toEqual({ colors: { primary: "#112233" } });
  });

  test("a name or title too long for a lower third is refused in plain words", async () => {
    const { salt, dev } = await team();
    await expect(
      dev.as.mutation(api.style.brandKits.save, {
        organizationId: salt,
        mine: true,
        kit: { person: { title: "x".repeat(61) } },
      }),
    ).rejects.toThrow(/Keep the title to 60 characters/);
  });

  test("a team of one sees only the team's kit, so nobody fills in two", async () => {
    const t = backend();
    const solo = await addTeam(t, "Just Me");
    const ana = await addPerson(t, "Ana Lee", [solo], "owner");
    const listed = await ana.as.query(api.style.brandKits.list, { organizationId: solo });
    expect(listed.mine).toBeNull();
  });

  test("it stays on the team it was made on and never reaches another", async () => {
    const t = backend();
    const salt = await addTeam(t, "Salt House");
    const other = await addTeam(t, "Other Team");
    const dev = await addPerson(t, "Dev Patel", [salt, other], "owner");
    await addPerson(t, "Maya Ortiz", [salt, other], "member");
    await dev.as.mutation(api.style.brandKits.save, {
      organizationId: salt,
      mine: true,
      kit: { colors: { primary: "#FF0000" } },
    });
    const there = await dev.as.query(api.style.brandKits.get, {
      organizationId: other,
      mine: true,
    });
    expect(there?.own).toEqual({});
    const brand = await t.run((ctx) => brandOf(ctx, other, null, dev.id));
    expect(brand.color).toBeUndefined();
  });
});

describe("the finished kit for Brand: Me", () => {
  test("the person's kit fills in on top of the team's, but never on a client's work", async () => {
    const { t, salt, dev } = await team();
    await dev.as.mutation(api.style.brandKits.save, {
      organizationId: salt,
      mine: true,
      kit: { colors: { primary: "#FF0000" } },
    });
    const acme = await dev.as.mutation(api.team.clients.create, {
      organizationId: salt,
      name: "Acme",
    });
    const kits = await t.run(async (ctx) => ({
      team: await resolveBrandKit(ctx, { organizationId: salt }),
      me: await resolveBrandKit(ctx, { organizationId: salt, asUserId: dev.id }),
      client: await resolveBrandKit(ctx, {
        organizationId: salt,
        clientId: acme,
        asUserId: dev.id,
      }),
    }));
    expect(kits.team.kit.colors?.primary).toBe("#112233");
    expect(kits.me.kit.colors?.primary).toBe("#FF0000");
    expect(kits.client.kit.colors?.primary).toBe("#112233");
    expect(kits.client.sources["colors.primary"]).toBe("team");
  });
});

describe("Brand: Me on automations and uploads", () => {
  test("picking Me keeps the picker's own kit; a client's work never takes it", async () => {
    const { t, salt, maya, dev } = await team();
    const automationId = await automationOn(t, salt, maya.id);
    await dev.as.mutation(api.team.clients.setForAutomation, {
      automationId,
      clientId: null,
      me: true,
    });
    expect(
      (await maya.as.query(api.automations.automations.get, { automationId }))?.brandUserId,
    ).toBe(dev.id);
    expect((await runOf(t, automationId)).brandUserId).toBe(dev.id);

    const acme = await dev.as.mutation(api.team.clients.create, {
      organizationId: salt,
      name: "Acme",
    });
    await expect(
      dev.as.mutation(api.team.clients.setForAutomation, {
        automationId,
        clientId: acme,
        me: true,
      }),
    ).rejects.toThrow(/never used for a client/);
    await dev.as.mutation(api.team.clients.setForAutomation, { automationId, clientId: acme });
    const automation = await t.run((ctx) => ctx.db.get(automationId));
    expect(automation).toMatchObject({ clientId: acme });
    expect(automation?.brandUserId).toBeUndefined();
    expect((await runOf(t, automationId)).brandUserId).toBeUndefined();
  });

  test("a file sent with Brand: Me runs in the sender's kit, unless the work is a client's", async () => {
    const { t, salt, maya, dev, upload } = await team();
    const automationId = await automationOn(t, salt, maya.id);
    const sent = await upload("talk.mp4", dev.id, { brandUserId: dev.id });
    expect((await runOf(t, automationId, { upload_id: sent })).brandUserId).toBe(dev.id);
    const plain = await upload("plain.mp4", dev.id);
    expect((await runOf(t, automationId, { upload_id: plain })).brandUserId).toBeUndefined();

    const acme = await dev.as.mutation(api.team.clients.create, {
      organizationId: salt,
      name: "Acme",
    });
    await maya.as.mutation(api.team.clients.setForAutomation, { automationId, clientId: acme });
    const forClient = await runOf(t, automationId, { upload_id: sent });
    expect(forClient.clientId).toBe(acme);
    expect(forClient.brandUserId).toBeUndefined();
  });

  test("a Brand: Me run's name lower third shows that person, not the usual speaker", async () => {
    const { t, salt, maya, dev } = await team();
    await maya.as.mutation(api.team.teamSettings.setMotion, {
      organizationId: salt,
      motion: {
        ...(await t.run((ctx) => motionSetupForWork(ctx, { organizationId: salt }))),
        hostName: "Maya Ortiz",
        hostRole: "Founder",
      },
    });
    await dev.as.mutation(api.style.brandKits.save, {
      organizationId: salt,
      mine: true,
      kit: { person: { title: "Host" } },
    });
    const setups = await t.run(async (ctx) => ({
      team: await motionSetupForWork(ctx, { organizationId: salt }),
      dev: await motionSetupForWork(ctx, { organizationId: salt, brandUserId: dev.id }),
    }));
    expect(setups.team).toMatchObject({ hostName: "Maya Ortiz", hostRole: "Founder" });
    expect(setups.dev).toMatchObject({ hostName: "Dev Patel", hostRole: "Host" });
  });
});

describe("the Brand: Me pickers", () => {
  test("offer your own kit, with everyone's names; a team of one gets no Me", async () => {
    const { salt, dev, maya } = await team();
    const picker = await dev.as.query(api.style.brandKits.picker, { organizationId: salt });
    expect(picker.canUseMine).toBe(true);
    expect(picker.you).toBe(dev.id);
    expect(picker.people.map((person) => person.name).sort()).toEqual(["Dev Patel", "Maya Ortiz"]);
    expect(maya.id).not.toBe(dev.id);
    const t = backend();
    const solo = await addTeam(t, "Just Me");
    const ana = await addPerson(t, "Ana Lee", [solo], "owner");
    expect(
      (await ana.as.query(api.style.brandKits.picker, { organizationId: solo })).canUseMine,
    ).toBe(false);
  });
});
