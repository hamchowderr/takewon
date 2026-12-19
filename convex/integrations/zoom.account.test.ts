import { createHmac } from "node:crypto";
import { describe, expect, test, vi } from "vitest";
import { api } from "../_generated/api";
import { addPerson, addTeam } from "../test.setup";
import {
  ZoomUser,
  refreshes,
  tradedWith,
  ACCOUNT_SECRET,
  setUp,
  comeBack,
  connect,
  sendEvent,
  completed,
  setAccountRecordings,
  setAdminRecordingsRefused,
} from "./zoom.testkit";

describe("a whole Zoom account", () => {
  const ADMIN: ZoomUser = {
    id: "zoom-user-admin",
    account_id: "zoom-account-1",
    email: "admin@salthouse.test",
    display_name: "Salt House Admin",
  };

  function withAccountApp() {
    process.env.ZOOM_ACCOUNT_CLIENT_ID = "zoom-account-client-id";
    process.env.ZOOM_ACCOUNT_CLIENT_SECRET = "zoom-account-client-secret";
    process.env.ZOOM_ACCOUNT_WEBHOOK_SECRET = ACCOUNT_SECRET;
  }

  async function connectWhole(setup: Awaited<ReturnType<typeof setUp>>, user = ADMIN) {
    const url = await setup.owner.as.mutation(api.integrations.zoom.startLink, {
      organizationId: setup.team,
      wholeAccount: true,
    });
    expect(new URL(url).searchParams.get("client_id")).toBe("zoom-account-client-id");
    return await comeBack(setup.t, url, "w1", user);
  }

  test("is offered only when the dashboard has the admin-managed app", async () => {
    const setup = await setUp();
    const before = await setup.owner.as.query(api.integrations.zoom.forTeam, {
      organizationId: setup.team,
    });
    expect(before).toMatchObject({ accountReady: false, wholeAccount: null, canManage: true });
    await expect(
      setup.owner.as.mutation(api.integrations.zoom.startLink, {
        organizationId: setup.team,
        wholeAccount: true,
      }),
    ).rejects.toThrow(/not set up/);
    withAccountApp();
    const after = await setup.owner.as.query(api.integrations.zoom.forTeam, {
      organizationId: setup.team,
    });
    expect(after?.accountReady).toBe(true);
  });

  test("a team owner connects it with the admin app; it sits beside their own Zoom", async () => {
    withAccountApp();
    const setup = await setUp();
    expect(await connect(setup)).toBe("connected");
    expect(await connectWhole(setup)).toBe("account_connected");
    expect(tradedWith.w1).toBe("account");
    expect(tradedWith.c1).toBe("person");

    const view = await setup.member.as.query(api.integrations.zoom.forTeam, {
      organizationId: setup.team,
    });
    expect(view?.wholeAccount).toMatchObject({
      zoomName: "Salt House Admin",
      zoomEmail: "admin@salthouse.test",
      memberName: "Jordan Lee",
      mine: false,
    });
    expect(view?.canManage).toBe(false);
    // The owner's own Zoom is still theirs, and is not listed as somebody else's.
    const mine = await setup.owner.as.query(api.integrations.zoom.forTeam, {
      organizationId: setup.team,
    });
    expect(mine?.me?.zoomName).toBe("Jordan Lee");
    expect(mine?.others).toEqual([]);
  });

  test("a plain member cannot connect or remove it", async () => {
    withAccountApp();
    const setup = await setUp();
    await expect(
      setup.member.as.mutation(api.integrations.zoom.startLink, {
        organizationId: setup.team,
        wholeAccount: true,
      }),
    ).rejects.toThrow(/owner or admin/);
    await connectWhole(setup);
    await expect(
      setup.member.as.mutation(api.integrations.zoom.disconnect, {
        organizationId: setup.team,
        wholeAccount: true,
      }),
    ).rejects.toThrow(/owner or admin/);
  });

  test("one Zoom account belongs to one team", async () => {
    withAccountApp();
    const setup = await setUp();
    await connectWhole(setup);
    const other = await addTeam(setup.t, "Other Studio");
    const boss = await addPerson(setup.t, "Ana Cruz", [other], "owner");
    const url = await boss.as.mutation(api.integrations.zoom.startLink, {
      organizationId: other,
      wholeAccount: true,
    });
    expect(await comeBack(setup.t, url, "w2", ADMIN)).toBe("account_taken");
    // Connecting again on the same team replaces it rather than adding a second.
    expect(await connectWhole(setup)).toBe("account_connected");
    const rows = await setup.t.run((ctx) => ctx.db.query("zoomConnections").collect());
    expect(rows.filter((one) => one.wholeAccount)).toHaveLength(1);
  });

  test("every host's finished recording comes in, sent to the account address", async () => {
    withAccountApp();
    const setup = await setUp();
    await connectWhole(setup);
    // Someone in the account who never connected anything hosted it.
    const event = completed("zoom-user-somebody-else");
    // The per-person app's address does not know this host.
    await sendEvent(setup.t, event);
    expect(await setup.t.run((ctx) => ctx.db.query("uploads").collect())).toHaveLength(0);
    // Signed with the person app's secret, the account address refuses it.
    expect((await sendEvent(setup.t, event, { path: "/zoom/account-events" })).status).toBe(401);
    const answer = await sendEvent(setup.t, event, {
      path: "/zoom/account-events",
      secret: ACCOUNT_SECRET,
    });
    expect(answer.status).toBe(204);
    const uploads = await setup.t.run((ctx) => ctx.db.query("uploads").collect());
    expect(uploads).toHaveLength(1);
    expect(uploads[0]).toMatchObject({ source: "zoom", createdBy: setup.owner.id });
    // Another account's recording is not this team's.
    await sendEvent(
      setup.t,
      { ...event, payload: { ...event.payload, account_id: "zoom-account-2" } },
      { path: "/zoom/account-events", secret: ACCOUNT_SECRET },
    );
    expect(await setup.t.run((ctx) => ctx.db.query("uploads").collect())).toHaveLength(1);
  });

  test("a host connected both ways gets one upload, not two", async () => {
    withAccountApp();
    const setup = await setUp();
    await connect(setup);
    await connectWhole(setup);
    await sendEvent(setup.t, completed());
    await sendEvent(setup.t, completed(), { path: "/zoom/account-events", secret: ACCOUNT_SECRET });
    expect(await setup.t.run((ctx) => ctx.db.query("uploads").collect())).toHaveLength(1);
  });

  test("Zoom checks the account address with the account app's secret", async () => {
    withAccountApp();
    const setup = await setUp();
    const answer = await sendEvent(
      setup.t,
      { event: "endpoint.url_validation", payload: { plainToken: "plain-1" } },
      { path: "/zoom/account-events", secret: ACCOUNT_SECRET },
    );
    expect(await answer.json()).toEqual({
      plainToken: "plain-1",
      encryptedToken: createHmac("sha256", ACCOUNT_SECRET).update("plain-1").digest("hex"),
    });
  });

  test("past recordings list everyone's, and any member can bring one in", async () => {
    withAccountApp();
    const setup = await setUp();
    await connectWhole(setup);
    setAccountRecordings([completed("zoom-user-somebody-else").payload.object]);
    const past = await setup.member.as.action(api.integrations.zoom.pastRecordings, {
      organizationId: setup.team,
    });
    expect(past.map((one) => one.meetingUuid)).toEqual(["meeting-uuid-1=="]);
    expect(
      await setup.member.as.action(api.integrations.zoom.bringIn, {
        organizationId: setup.team,
        meetingUuid: "meeting-uuid-1==",
      }),
    ).toBe("started");
  });

  test("past recordings are asked of every host, page by page, never the master-only list", async () => {
    withAccountApp();
    const setup = await setUp();
    await connectWhole(setup);
    setAccountRecordings([completed("zoom-user-somebody-else").payload.object]);
    const asked: string[] = [];
    const real = globalThis.fetch;
    vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) => {
      asked.push(String(input));
      return real(input, init);
    });
    await setup.owner.as.action(api.integrations.zoom.pastRecordings, {
      organizationId: setup.team,
    });
    const paths = asked.map((one) => new URL(one).pathname);
    expect(paths).not.toContain("/v2/accounts/me/recordings");
    expect(paths).toEqual(
      expect.arrayContaining([
        "/v2/users",
        "/v2/users/zoom-user-admin/recordings",
        "/v2/users/zoom-user-somebody-else/recordings",
      ]),
    );
    expect(paths.filter((one) => one === "/v2/users")).toHaveLength(2);
  });

  test("a refusal from Zoom says Zoom's own reason", async () => {
    withAccountApp();
    const setup = await setUp();
    await connectWhole(setup);
    setAdminRecordingsRefused(true);
    await expect(
      setup.owner.as.action(api.integrations.zoom.pastRecordings, { organizationId: setup.team }),
    ).rejects.toThrow("Zoom did not list your recordings (HTTP 401): Invalid access token.");
  });

  test("its sign-in is renewed with the account app's keys", async () => {
    withAccountApp();
    const setup = await setUp();
    await connectWhole(setup);
    await setup.t.run(async (ctx) => {
      const row = (await ctx.db.query("zoomConnections").collect())[0];
      await ctx.db.patch(row._id, { expiresAt: Date.now() });
    });
    setAccountRecordings([]);
    await setup.owner.as.action(api.integrations.zoom.pastRecordings, {
      organizationId: setup.team,
    });
    expect(refreshes).toBe(1);
    expect(tradedWith["refresh-1"]).toBe("account");
  });

  test("disconnecting, or removing the admin app in Zoom, forgets only the whole account", async () => {
    withAccountApp();
    const setup = await setUp();
    await connect(setup);
    await connectWhole(setup);
    const removed = {
      event: "app_deauthorized",
      payload: { account_id: "zoom-account-1", user_id: ADMIN.id },
    };
    await sendEvent(setup.t, removed, { path: "/zoom/account-events", secret: ACCOUNT_SECRET });
    let rows = await setup.t.run((ctx) => ctx.db.query("zoomConnections").collect());
    expect(rows.map((one) => Boolean(one.wholeAccount))).toEqual([false]);

    await connectWhole(setup);
    await setup.owner.as.mutation(api.integrations.zoom.disconnect, {
      organizationId: setup.team,
      wholeAccount: true,
    });
    rows = await setup.t.run((ctx) => ctx.db.query("zoomConnections").collect());
    expect(rows.map((one) => Boolean(one.wholeAccount))).toEqual([false]);
  });
});
