import { createHmac } from "node:crypto";
import { describe, expect, test, vi } from "vitest";
import { api, components, internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { isFromZoom, pickRecordingFile, recordingFileName } from "../lib/zoom";
import { addPerson, addTeam } from "../test.setup";
import { expireLinked, linkedAccounts } from "../lib/linkAccount.testkit";
import { ZOOM, ZOOM_ACCOUNT } from "../lib/linkProviders/shared";
import {
  SECRET,
  refreshes,
  toolkitCalls,
  JORDAN,
  setUp,
  beginZoom,
  codes,
  connect,
  revoked,
  setRefreshStatus,
  tradedWith,
  zoomBack,
  sendEvent,
  FILES,
  completed,
  setRecordings,
} from "./zoom.testkit";

describe("picking the file to bring in", () => {
  test("the shared screen with the speaker comes first, then the sound alone", () => {
    expect(pickRecordingFile(FILES)?.id).toBe("file-screen");
    expect(pickRecordingFile([FILES[2]])).toMatchObject({ id: "file-audio", extension: "m4a" });
    expect(pickRecordingFile([{ ...FILES[1], status: "processing" }])).toBeNull();
    expect(pickRecordingFile([])).toBeNull();
  });

  test("names the file after the meeting and its day", () => {
    expect(recordingFileName("Weekly Sync: Launch / Plan", Date.UTC(2026, 10, 18, 17), "mp4")).toBe(
      "Weekly Sync Launch Plan 2026-11-18.mp4",
    );
    expect(recordingFileName("  ", Date.UTC(2026, 10, 18), "m4a")).toBe(
      "Zoom meeting 2026-11-18.m4a",
    );
  });

  test("an event is from Zoom only with the right signature, and only while it is fresh", async () => {
    const now = Date.UTC(2026, 10, 18, 17);
    const stamp = String(now / 1000);
    const sign = (key: string) =>
      `v0=${createHmac("sha256", key).update(`v0:${stamp}:{}`).digest("hex")}`;
    expect(await isFromZoom(SECRET, stamp, "{}", sign(SECRET), now)).toBe(true);
    expect(await isFromZoom(SECRET, stamp, "{}", sign("other"), now)).toBe(false);
    expect(await isFromZoom(SECRET, stamp, "{ }", sign(SECRET), now)).toBe(false);
    expect(await isFromZoom(SECRET, stamp, "{}", sign(SECRET), now + 10 * 60 * 1000)).toBe(false);
  });
});

describe("connecting Zoom", () => {
  test("a member signs in with Zoom and Settings shows their account; Better Auth keeps the tokens", async () => {
    const setup = await setUp();
    const begun = await beginZoom(setup.t, setup.owner);
    const start = new URL(begun.url);
    expect(start.origin + start.pathname).toBe("https://zoom.test/oauth/authorize");
    expect(start.searchParams.get("client_id")).toBe("zoom-client-id");
    expect(start.searchParams.get("redirect_uri")).toBe("https://site.test/zoom/callback");
    // Zoom's apps carry their scopes themselves, so none are asked for.
    expect(start.searchParams.get("scope")).toBeNull();

    expect(await zoomBack(setup.t, begun, "c1", JORDAN)).toBe("linked");
    // The code was traded with the member's app's own keys, sent as Zoom asks.
    expect(tradedWith.c1).toBe("person");
    expect(
      await setup.owner.as.action(api.integrations.zoom.attach, { organizationId: setup.team }),
    ).toBe("connected");
    const view = await setup.owner.as.query(api.integrations.zoom.forTeam, {
      organizationId: setup.team,
    });
    expect(view?.me).toMatchObject({
      zoomName: "Jordan Lee",
      zoomEmail: JORDAN.email,
      autoImport: true,
    });
    const memberView = await setup.member.as.query(api.integrations.zoom.forTeam, {
      organizationId: setup.team,
    });
    expect(memberView?.me).toBeNull();
    expect(memberView?.others).toEqual([{ zoomName: "Jordan Lee", memberName: "Jordan Lee" }]);

    const [row] = await setup.t.run((ctx) => ctx.db.query("zoomConnections").collect());
    const [linked] = await linkedAccounts(setup.t, ZOOM);
    expect(row.authAccountId).toBe(linked._id);
    expect(row.accessTokenCipher).toBeUndefined();
    expect(linked.accessToken).not.toContain("access-c1");
    expect(linked.refreshToken).not.toContain("refresh-1");
  });

  test("an answer handed to the other Zoom app does not sign anyone in", async () => {
    const setup = await setUp();
    process.env.ZOOM_ACCOUNT_CLIENT_ID = "zoom-account-client-id";
    process.env.ZOOM_ACCOUNT_CLIENT_SECRET = "zoom-account-client-secret";
    process.env.ZOOM_ACCOUNT_WEBHOOK_SECRET = "zoom-account-webhook-secret-token";
    const begun = await beginZoom(setup.t, setup.owner);
    expect(await zoomBack(setup.t, begun, "c1", JORDAN, "account")).toBe("refused");
    expect(await linkedAccounts(setup.t, ZOOM)).toEqual([]);
    expect(await linkedAccounts(setup.t, ZOOM_ACCOUNT)).toEqual([]);
  });

  test("a made-up sign-in is refused, and so is a Zoom account already on another team", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout"] });
    const setup = await setUp();
    const madeUp = await setup.t.fetch("/api/auth/callback/zoom?code=c9&state=nope", {
      method: "GET",
    });
    expect(madeUp.status).toBe(302);
    expect(madeUp.headers.get("location")).not.toContain("zoom=linked");

    expect(await connect(setup)).toBe("connected");
    // Better Auth links a Zoom user to one person, so someone else cannot link it at all.
    const otherTeam = await addTeam(setup.t, "Other Studio");
    const stranger = await addPerson(setup.t, "Sam Park", [otherTeam]);
    expect(await connect(setup, JORDAN, { person: stranger, team: otherTeam, code: "c2" })).toBe(
      "refused",
    );
    // The same person cannot put it on a second team either.
    const second = await addTeam(setup.t, "Second Studio");
    await setup.t.run(async (ctx) => {
      await ctx.runMutation(components.betterAuth.adapter.create, {
        input: {
          model: "member",
          data: {
            organizationId: second,
            userId: setup.owner.id,
            role: "owner",
            createdAt: Date.now(),
          },
        },
      });
    });
    expect(await connect(setup, JORDAN, { team: second, code: "c3" })).toBe("taken");
    await setup.t.finishAllScheduledFunctions(vi.runAllTimers);
  });

  test("Settings says so when nothing was linked, or Zoom cannot be reached", async () => {
    const setup = await setUp();
    expect(
      await setup.owner.as.action(api.integrations.zoom.attach, { organizationId: setup.team }),
    ).toBe("refused");
    const begun = await beginZoom(setup.t, setup.owner);
    await zoomBack(setup.t, begun, "c1", JORDAN);
    delete codes.c1;
    expect(
      await setup.owner.as.action(api.integrations.zoom.attach, { organizationId: setup.team }),
    ).toBe("unreachable");
  });

  test("someone not on the team cannot put a Zoom on it, and the sign-in is let go", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout"] });
    const setup = await setUp();
    const otherTeam = await addTeam(setup.t, "Other Studio");
    const stranger = await addPerson(setup.t, "Sam Park", [otherTeam]);
    expect(await connect(setup, JORDAN, { person: stranger })).toBe("not_member");
    await setup.t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(await linkedAccounts(setup.t, ZOOM)).toEqual([]);
    expect(revoked).toEqual(["access-c1"]);
  });

  test("nothing to connect when the dashboard has no Zoom app", async () => {
    delete process.env.ZOOM_WEBHOOK_SECRET;
    const setup = await setUp();
    expect(
      (await setup.owner.as.query(api.integrations.zoom.forTeam, { organizationId: setup.team }))
        ?.ready,
    ).toBe(false);
    expect(
      await setup.owner.as.action(api.integrations.zoom.attach, { organizationId: setup.team }),
    ).toBe("not_ready");
  });

  test("disconnecting forgets the account and tells Zoom", async () => {
    vi.useFakeTimers();
    const setup = await setUp();
    await connect(setup);
    await setup.owner.as.mutation(api.integrations.zoom.disconnect, { organizationId: setup.team });
    await setup.t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(await setup.t.run((ctx) => ctx.db.query("zoomConnections").collect())).toEqual([]);
    expect(await linkedAccounts(setup.t, ZOOM)).toEqual([]);
    expect(revoked).toEqual(["access-c1"]);
  });
});

describe("Zoom's events", () => {
  test("Zoom's check of the address is answered with the signed token", async () => {
    const setup = await setUp();
    const answer = await setup.t.fetch("/zoom/events", {
      method: "POST",
      body: JSON.stringify({ event: "endpoint.url_validation", payload: { plainToken: "abc123" } }),
    });
    expect(answer.status).toBe(200);
    expect(await answer.json()).toEqual({
      plainToken: "abc123",
      encryptedToken: createHmac("sha256", SECRET).update("abc123").digest("hex"),
    });
  });

  test("an event signed with the wrong secret, or too old, does nothing", async () => {
    const setup = await setUp();
    await connect(setup);
    expect((await sendEvent(setup.t, completed(), { secret: "wrong" })).status).toBe(401);
    const old = String(Math.floor(Date.now() / 1000) - 3600);
    expect((await sendEvent(setup.t, completed(), { timestamp: old })).status).toBe(401);
    expect(await setup.t.run((ctx) => ctx.db.query("uploads").collect())).toEqual([]);
  });

  test("a finished recording becomes an upload on its way, streamed by the toolkit", async () => {
    const setup = await setUp();
    await connect(setup);
    expect((await sendEvent(setup.t, completed())).status).toBe(204);
    // Zoom sends an event again when an answer is slow: still one upload.
    await sendEvent(setup.t, completed());

    const uploads = await setup.t.run((ctx) => ctx.db.query("uploads").collect());
    expect(uploads).toHaveLength(1);
    expect(uploads[0]).toMatchObject({
      fileName: "Weekly Sync Launch Plan 2026-11-18.mp4",
      contentType: "video/mp4",
      size: 2_000_000,
      status: "uploading",
      source: "zoom",
      createdBy: setup.owner.id,
    });
    expect(uploads[0].key).toMatch(/^Uploads\/Zoom\/Weekly Sync Launch Plan 2026-11-18\.mp4$/);

    const jobs = await setup.t.run((ctx) => ctx.db.query("jobs").collect());
    expect(jobs).toHaveLength(1);
    expect(jobs[0].stepId).toBe("storage-upload-s3");
    expect(jobs[0].input).toEqual({
      file_url: "https://zoom.test/rec/download/screen",
      filename: `teams/${setup.team}/${uploads[0].key}`,
    });
    // The download token is never kept where the job is.
    expect(JSON.stringify(jobs[0])).not.toContain("zoom-download-token");
    // Step jobs on the Steps page leave it out.
    expect(
      await setup.owner.as.query(api.automations.jobs.list, { organizationId: setup.team }),
    ).toEqual([]);

    const view = await setup.owner.as.query(api.integrations.zoom.forTeam, {
      organizationId: setup.team,
    });
    expect(view?.imports).toMatchObject([
      { topic: "Weekly Sync: Launch / Plan", status: "importing" },
    ]);
  });

  test("with bringing in switched off, a finished recording waits", async () => {
    const setup = await setUp();
    await connect(setup);
    await setup.owner.as.mutation(api.integrations.zoom.setAutoImport, {
      organizationId: setup.team,
      autoImport: false,
    });
    await sendEvent(setup.t, completed());
    expect(await setup.t.run((ctx) => ctx.db.query("uploads").collect())).toEqual([]);
  });

  test("a recording of someone not connected, or with nothing finished, is left alone", async () => {
    const setup = await setUp();
    await connect(setup);
    await sendEvent(setup.t, completed("someone-else"));
    await sendEvent(setup.t, completed(JORDAN.id, [{ ...FILES[1], status: "processing" }]));
    expect(await setup.t.run((ctx) => ctx.db.query("uploads").collect())).toEqual([]);
  });

  test("with no toolkit, the import says what to do", async () => {
    const setup = await setUp({ toolkit: false });
    await connect(setup);
    await sendEvent(setup.t, completed());
    const view = await setup.owner.as.query(api.integrations.zoom.forTeam, {
      organizationId: setup.team,
    });
    expect(view?.imports).toMatchObject([
      { status: "failed", error: expect.stringMatching(/toolkit/) },
    ]);
    expect(await setup.t.run((ctx) => ctx.db.query("uploads").collect())).toEqual([]);
  });

  test("removing the app in Zoom forgets the account", async () => {
    const setup = await setUp();
    await connect(setup);
    await sendEvent(setup.t, {
      event: "app_deauthorized",
      payload: { account_id: "zoom-account-1", user_id: JORDAN.id, client_id: "zoom-client-id" },
    });
    expect(await setup.t.run((ctx) => ctx.db.query("zoomConnections").collect())).toEqual([]);
  });
});

describe("the toolkit bringing a recording in", () => {
  async function started() {
    // Scheduled work (the job being sent) waits, so each test sends it itself.
    vi.useFakeTimers({ toFake: ["setTimeout"] });
    const setup = await setUp();
    await connect(setup);
    await sendEvent(setup.t, completed());
    const [job] = await setup.t.run((ctx) => ctx.db.query("jobs").collect());
    return { ...setup, job };
  }

  test("bringing it in leaves the shared line alone; the job is put in line right after", async () => {
    // The line is shared by every team, so an import that wrote to it clashed with jobs
    // starting or finishing at the same moment, and the file was lost.
    const { t, job } = await started();
    expect(job.queueItemId).toBeUndefined();
    const scheduled = await t.run((ctx) => ctx.db.system.query("_scheduled_functions").collect());
    expect(scheduled.map((one) => one.name)).toContain("automations/jobs:pumpTeam");
  });

  test("the toolkit is sent Zoom's download token as a sign-in header", async () => {
    const { t, job } = await started();
    await t.action(internal.automations.jobs.dispatch, { jobId: job._id });
    expect(toolkitCalls).toHaveLength(1);
    expect(toolkitCalls[0].url).toBe("https://toolkit.example/v1/s3/upload");
    expect(toolkitCalls[0].body).toMatchObject({
      file_url: "https://zoom.test/rec/download/screen",
      download_headers: { Authorization: "Bearer zoom-download-token" },
    });
    expect((await t.run((ctx) => ctx.db.get(job._id)))?.status).toBe("running");
  });

  test("without a download token, the account's sign-in is renewed and used", async () => {
    const { t, job } = await started();
    await t.run(async (ctx) => {
      const [found] = await ctx.db.query("zoomImports").collect();
      await ctx.db.patch(found._id, { downloadTokenCipher: undefined });
    });
    await expireLinked(t, ZOOM);
    await t.action(internal.automations.jobs.dispatch, { jobId: job._id });
    expect(refreshes).toBe(1);
    expect(toolkitCalls[0].body.download_headers).toEqual({ Authorization: "Bearer access-2" });
  });

  test("when Zoom refuses the renewal, the import says to connect Zoom again", async () => {
    const { t, job } = await started();
    await t.run(async (ctx) => {
      const [found] = await ctx.db.query("zoomImports").collect();
      await ctx.db.patch(found._id, { downloadTokenCipher: undefined });
    });
    await expireLinked(t, ZOOM);
    setRefreshStatus(400);
    await t.action(internal.automations.jobs.dispatch, { jobId: job._id });
    expect(toolkitCalls).toEqual([]);
    const after = await t.run((ctx) => ctx.db.get(job._id));
    expect(after?.status).toBe("failed");
    expect(after?.error).toMatch(/Connect Zoom again/);
    expect(after?.permanent).toBe(true);
  });

  test("when Zoom cannot be reached for the renewal, the import is tried again later", async () => {
    const { t, job } = await started();
    await t.run(async (ctx) => {
      const [found] = await ctx.db.query("zoomImports").collect();
      await ctx.db.patch(found._id, { downloadTokenCipher: undefined });
    });
    await expireLinked(t, ZOOM);
    setRefreshStatus(503);
    await t.action(internal.automations.jobs.dispatch, { jobId: job._id });
    expect(toolkitCalls).toEqual([]);
    // Failed for now, but not for good: the job can be sent again.
    const after = await t.run((ctx) => ctx.db.get(job._id));
    expect(after?.error).toBe("Zoom could not be reached. Try again in a minute.");
    expect(after?.permanent).toBeUndefined();
  });

  test("once the file is in, it is a ready upload in the library", async () => {
    const { t, team, owner, job } = await started();
    await t.mutation(internal.automations.jobs.finish, {
      jobId: job._id,
      ok: true,
      result: { file_url: "https://r2.example/x.mp4" },
    });
    const [upload] = await t.run((ctx) => ctx.db.query("uploads").collect());
    expect(upload.status).toBe("ready");
    const library = await t.run((ctx) => ctx.db.query("libraryItems").collect());
    expect(library.map((item) => item.uploadId)).toEqual([upload._id]);
    const view = await owner.as.query(api.integrations.zoom.forTeam, { organizationId: team });
    expect(view?.imports).toMatchObject([{ status: "done" }]);
    // The copy is not shown as a step's output.
    expect(await owner.as.query(api.automations.jobs.outputs, { organizationId: team })).toEqual(
      [],
    );
  });

  test("a failed copy says why, takes the upload away, and can be brought in again", async () => {
    const { t, team, owner, job } = await started();
    await t.mutation(internal.automations.jobs.finish, {
      jobId: job._id,
      ok: false,
      error: "403 Forbidden",
    });
    expect(await t.run((ctx) => ctx.db.query("uploads").collect())).toEqual([]);
    const view = await owner.as.query(api.integrations.zoom.forTeam, { organizationId: team });
    expect(view?.imports).toMatchObject([{ status: "failed", error: "403 Forbidden" }]);

    setRecordings([completed().payload.object]);
    const past = await owner.as.action(api.integrations.zoom.pastRecordings, {
      organizationId: team,
    });
    expect(past).toMatchObject([{ meetingUuid: "meeting-uuid-1==", brought: false, minutes: 42 }]);
    expect(
      await owner.as.action(api.integrations.zoom.bringIn, {
        organizationId: team,
        meetingUuid: "meeting-uuid-1==",
      }),
    ).toBe("started");
    const imports = await t.run((ctx) => ctx.db.query("zoomImports").collect());
    expect(imports).toHaveLength(1);
    expect(imports[0].status).toBe("importing");
    expect(imports[0].jobId).not.toBe(job._id as Id<"jobs">);
  });
});

describe("past recordings", () => {
  test("lists the last 30 days, and brings one in by hand once", async () => {
    const setup = await setUp();
    await connect(setup);
    setRecordings([completed().payload.object]);
    const past = await setup.owner.as.action(api.integrations.zoom.pastRecordings, {
      organizationId: setup.team,
    });
    expect(past).toEqual([
      {
        meetingUuid: "meeting-uuid-1==",
        topic: "Weekly Sync: Launch / Plan",
        startTime: Date.UTC(2026, 10, 18, 17),
        minutes: 42,
        size: 2_000_000,
        brought: false,
      },
    ]);
    const args = { organizationId: setup.team, meetingUuid: "meeting-uuid-1==" };
    expect(await setup.owner.as.action(api.integrations.zoom.bringIn, args)).toBe("started");
    expect(await setup.owner.as.action(api.integrations.zoom.bringIn, args)).toBe("already");
    const again = await setup.owner.as.action(api.integrations.zoom.pastRecordings, {
      organizationId: setup.team,
    });
    expect(again[0].brought).toBe(true);
    await expect(
      setup.owner.as.action(api.integrations.zoom.bringIn, { ...args, meetingUuid: "made-up" }),
    ).rejects.toThrow(/no longer has/);
  });

  test("someone who has not connected Zoom is asked to", async () => {
    const setup = await setUp();
    await expect(
      setup.member.as.action(api.integrations.zoom.pastRecordings, { organizationId: setup.team }),
    ).rejects.toThrow(/Connect your Zoom/);
  });
});
