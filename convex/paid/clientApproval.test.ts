import { describe, expect, test } from "vitest";

import { api } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { startRun } from "../lib/runStart";
import { addPerson, addTeam, backend, licensedCopy } from "../test.setup";

// An Approval step that lets the client decide: the files wait in the client's portal,
// and the client's answer there decides the step. Client review is a paid feature on a
// self-hosted copy.
licensedCopy();

const FILE = "https://files.example/launch_teaser.mp4";
const GUEST = "riley-browser-0001";

async function waiting({ client = true }: { client?: boolean } = {}) {
  const t = backend();
  const team = await addTeam(t, "Northlight Media");
  const owner = await addPerson(t, "Maya Ortiz", [team], "owner");
  const acme = await owner.as.mutation(api.team.clients.create, {
    organizationId: team,
    name: "Acme",
  });
  const bright = await owner.as.mutation(api.team.clients.create, {
    organizationId: team,
    name: "Bright Co",
  });
  const portal = (clientId: Id<"clients">) =>
    owner.as.mutation(api.paid.portal.set, {
      clientId,
      allowVerdict: false,
      showTeamComments: false,
    });
  const acmeToken = await portal(acme);
  const brightToken = await portal(bright);
  const runId = await t.run(async (ctx) => {
    const automationId = await ctx.db.insert("automations", {
      organizationId: team,
      name: "Launch teasers",
      enabled: true,
      trigger: { kind: "webhook" },
      nodes: [
        {
          id: "approval",
          kind: "approval",
          input: client ? { client: true } : {},
          position: { x: 0, y: 0 },
        },
      ],
      edges: [],
      hookToken: "token",
      nextRunAt: null,
      clientId: acme,
      createdBy: owner.id,
      updatedAt: Date.now(),
    });
    const automation = await ctx.db.get(automationId);
    const started = await startRun(ctx, automation!, "webhook", { file_url: FILE }, null);
    if (!started.ok) throw new Error(started.message);
    return started.runId;
  });
  const step = () =>
    t.run((ctx) =>
      ctx.db
        .query("runSteps")
        .withIndex("by_run", (q) => q.eq("runId", runId))
        .unique(),
    );
  return { t, owner, acmeToken, brightToken, step };
}

describe("an approval the client decides", () => {
  test("waits in the client's portal, and their approval lets the run carry on", async () => {
    const { t, acmeToken, brightToken, step } = await waiting();
    const view = await t.query(api.paid.portal.view, { token: acmeToken });
    expect(view!.approvals).toEqual([
      { _id: expect.any(String), title: "Launch teasers", at: expect.any(Number) },
    ]);
    expect((await t.query(api.paid.portal.view, { token: brightToken }))!.approvals).toEqual([]);
    const reviewId = view!.approvals[0]._id;
    await expect(
      t.mutation(api.paid.portal.openApproval, { token: brightToken, reviewId }),
    ).rejects.toThrow(/not here/);

    // The portal does not let the client give verdicts on projects; on this it may.
    const share = await t.mutation(api.paid.portal.openApproval, { token: acmeToken, reviewId });
    await t.mutation(api.paid.sharedReview.verdict, {
      token: share,
      guestId: GUEST,
      name: "Riley Chen",
      approved: true,
    });
    expect(await step()).toMatchObject({
      status: "done",
      decidedByClient: "Riley Chen",
      outputs: [FILE],
    });
    // The room says the client decided, not the team.
    expect(await t.query(api.paid.sharedReview.room, { token: share })).toMatchObject({
      status: "approved",
      decidedByClient: true,
      verdict: { name: "Riley Chen", approved: true },
    });
    expect((await t.query(api.paid.portal.view, { token: acmeToken }))!.approvals).toEqual([]);
  });

  test("asking for changes sends it back", async () => {
    const { t, acmeToken, step } = await waiting();
    const [approval] = (await t.query(api.paid.portal.view, { token: acmeToken }))!.approvals;
    const share = await t.mutation(api.paid.portal.openApproval, {
      token: acmeToken,
      reviewId: approval._id,
    });
    await t.mutation(api.paid.sharedReview.verdict, {
      token: share,
      guestId: GUEST,
      name: "Riley Chen",
      approved: false,
    });
    expect(await step()).toMatchObject({
      status: "failed",
      decidedByClient: "Riley Chen",
      error: "Sent back: Riley Chen asked for changes.",
    });
  });

  test("an approval step that does not ask the client stays off the portal", async () => {
    const { t, acmeToken, step } = await waiting({ client: false });
    expect((await t.query(api.paid.portal.view, { token: acmeToken }))!.approvals).toEqual([]);
    expect((await step())?.status).toBe("waiting_approval");
  });
});
