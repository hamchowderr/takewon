import { describe, expect, test } from "vitest";

import { api } from "../_generated/api";
import { captionSetupForWork } from "../lib/kitPicks";
import { motionSetupForWork } from "../lib/motion";
import { addPerson, addTeam, backend } from "../test.setup";

const PREMIUM = "builtin:kit/caption-premium";
const MUSIC = "builtin:kit/caption-music";
const NEWS = "builtin:kit/titles-news";

async function team() {
  const t = backend();
  const salt = await addTeam(t, "Salt House");
  const maya = await addPerson(t, "Maya Ortiz", [salt], "owner");
  const dev = await addPerson(t, "Dev Patel", [salt], "member");
  const acme = await maya.as.mutation(api.team.clients.create, {
    organizationId: salt,
    name: "Acme",
  });
  return { t, salt, maya, dev, acme };
}

describe("a kit picks a caption kit and a titles kit", () => {
  test("the team kit's caption kit becomes the team's one caption look", async () => {
    const { t, salt, maya } = await team();
    await maya.as.mutation(api.style.brandKits.save, {
      organizationId: salt,
      kit: { kits: { captions: PREMIUM }, colors: { primary: "#112233" } },
    });
    const setup = await t.run((ctx) => captionSetupForWork(ctx, { organizationId: salt }));
    expect(setup.byShape).toMatchObject({ vertical: "Quiet", square: "Quiet", wide: "Arthouse" });
    // Kept in one place: Settings shows it, and the kit holds no pick of its own.
    const settings = await maya.as.query(api.team.teamSettings.get, { organizationId: salt });
    expect(settings.captions.byShape).toMatchObject({ vertical: "Quiet", wide: "Arthouse" });
    const kit = await maya.as.query(api.style.brandKits.get, { organizationId: salt });
    expect(kit?.own).toEqual({ colors: { primary: "#112233" } });
    expect(kit?.captions.setup.byShape.vertical).toBe("Quiet");
  });

  test("Settings and Style Setup change the same look the brand kit picked", async () => {
    const { t, salt, maya } = await team();
    await maya.as.mutation(api.style.brandKits.save, {
      organizationId: salt,
      kit: { kits: { captions: PREMIUM } },
    });
    const settings = await maya.as.query(api.team.teamSettings.get, { organizationId: salt });
    await maya.as.mutation(api.team.teamSettings.setCaptions, {
      organizationId: salt,
      captions: { ...settings.captions, byShape: { ...settings.captions.byShape, wide: "Clean" } },
    });
    let setup = await t.run((ctx) => captionSetupForWork(ctx, { organizationId: salt }));
    expect(setup.byShape).toMatchObject({ vertical: "Quiet", wide: "Clean" });

    await maya.as.mutation(api.style.styleSetup.apply, {
      organizationId: salt,
      captionStyle: { name: "Salt House brand", look: { style: "highlight" } },
    });
    setup = await t.run((ctx) => captionSetupForWork(ctx, { organizationId: salt }));
    expect(setup.byShape).toEqual({
      vertical: "Salt House brand",
      wide: "Salt House brand",
      square: "Salt House brand",
    });
  });

  test("an automation for a client shows the client's look on its caption steps", async () => {
    const { salt, maya, dev, acme } = await team();
    await dev.as.mutation(api.style.brandKits.save, {
      organizationId: salt,
      clientId: acme,
      kit: { kits: { captions: MUSIC } },
    });
    const automationId = await maya.as.mutation(api.automations.automations.create, {
      organizationId: salt,
      name: "Clips",
    });
    const before = await maya.as.query(api.style.brandKits.captionsFor, {
      organizationId: salt,
      automationId,
    });
    expect(before?.from).toEqual({ kind: "team" });
    await maya.as.mutation(api.team.clients.setForAutomation, { automationId, clientId: acme });
    const after = await maya.as.query(api.style.brandKits.captionsFor, {
      organizationId: salt,
      automationId,
    });
    expect(after?.from).toEqual({ kind: "client", name: "Acme", clientId: acme });
    expect(after?.setup.byShape.vertical).toBe("Downbeat");
  });

  test("a client's pick wins on its work only, and Brand: Me falls back to the team's", async () => {
    const { t, salt, maya, dev, acme } = await team();
    await maya.as.mutation(api.style.brandKits.save, {
      organizationId: salt,
      kit: { kits: { captions: PREMIUM } },
    });
    await dev.as.mutation(api.style.brandKits.save, {
      organizationId: salt,
      clientId: acme,
      kit: { kits: { captions: MUSIC } },
    });
    const setups = await t.run(async (ctx) => ({
      team: await captionSetupForWork(ctx, { organizationId: salt }),
      client: await captionSetupForWork(ctx, { organizationId: salt, clientId: acme }),
      me: await captionSetupForWork(ctx, { organizationId: salt, brandUserId: dev.id }),
    }));
    expect(setups.client.byShape.vertical).toBe("Downbeat");
    expect(setups.team.byShape.vertical).toBe("Quiet");
    expect(setups.me.byShape.vertical).toBe("Quiet");
  });

  test("a person's own pick is used for Brand: Me", async () => {
    const { t, salt, dev } = await team();
    await dev.as.mutation(api.style.brandKits.save, {
      organizationId: salt,
      mine: true,
      kit: { kits: { captions: MUSIC } },
    });
    const setups = await t.run(async (ctx) => ({
      team: await captionSetupForWork(ctx, { organizationId: salt }),
      me: await captionSetupForWork(ctx, { organizationId: salt, brandUserId: dev.id }),
    }));
    expect(setups.me.byShape.vertical).toBe("Downbeat");
    expect(setups.team.byShape.vertical).toBeUndefined();
  });

  test("the titles kit sets the lower third, title and chapter designs", async () => {
    const { t, salt, maya, acme } = await team();
    await maya.as.mutation(api.style.brandKits.save, {
      organizationId: salt,
      clientId: acme,
      kit: { kits: { titles: NEWS } },
    });
    const setups = await t.run(async (ctx) => ({
      team: await motionSetupForWork(ctx, { organizationId: salt }),
      client: await motionSetupForWork(ctx, { organizationId: salt, clientId: acme }),
    }));
    expect(setups.client.style.designs).toMatchObject({
      lower_third: "news",
      title: "stack",
      chapter: "band",
    });
    expect(setups.team.style.designs).not.toMatchObject({ lower_third: "news", title: "stack" });
  });

  test("a pick that isn't a kit of that kind in the library is refused in plain words", async () => {
    const { salt, maya } = await team();
    await expect(
      maya.as.mutation(api.style.brandKits.save, {
        organizationId: salt,
        kit: { kits: { captions: NEWS } },
      }),
    ).rejects.toThrow(/That caption kit isn't in your library/);
    await expect(
      maya.as.mutation(api.style.brandKits.save, {
        organizationId: salt,
        kit: { kits: { titles: "saved:nothing-here" } },
      }),
    ).rejects.toThrow(/That titles kit isn't in your library/);
  });
});
