import { describe, expect, test, vi } from "vitest";
import { api, components, internal } from "../_generated/api";
import { apiArg, mediaOf, pickFile, sendFolderOf } from "../lib/dropbox";
import { sessionCookie } from "../lib/linkAccount.testkit";
import { addTeam } from "../test.setup";
import {
  AUTH,
  tokenForms,
  tree,
  gone,
  toolkitCalls,
  rpcCalls,
  JORDAN,
  MAYA_TEAM,
  file,
  folder,
  setUp,
  comeBack,
  dropboxAccounts,
  expireTokens,
  startLink,
  connect,
  runScheduled,
  notify,
  uploads,
  imports,
  setRefuseRefresh,
  setPending,
  type SetUp,
} from "./dropbox.testkit";

const browseRoot = (setup: SetUp) =>
  setup.owner.as.action(api.integrations.dropboxFolders.browse, {
    organizationId: setup.team,
    path: "",
  });

describe("reading Dropbox", () => {
  test("videos, sounds and pictures come in; documents and folders do not", () => {
    expect(mediaOf("Day 1.MOV")).toEqual({ kind: "video", contentType: "video/quicktime" });
    expect(mediaOf("voice.m4a")?.kind).toBe("audio");
    expect(mediaOf("logo.png")?.kind).toBe("image");
    expect(mediaOf("brief.pdf")).toBeNull();
    expect(mediaOf("project.zip")).toBeNull();
    expect(pickFile(file("/Raw footage/a.mp4"))).toMatchObject({
      fileId: "id:/Raw footage/a.mp4",
      kind: "video",
      contentType: "video/mp4",
    });
    expect(pickFile(file("/Raw footage/notes.docx"))).toBeNull();
    expect(pickFile(folder("/Raw footage"))).toBeNull();
    expect(pickFile({ ...file("/a.mp4"), size: 0 })).toBeNull();
    expect(pickFile({ ...file("/a.mp4"), is_downloadable: false })).toBeNull();
    expect(pickFile({ ...file("/a.mp4"), ".tag": "deleted" })).toBeNull();
  });

  test("settings for Dropbox are sent as plain ASCII, and folders get sensible names", () => {
    expect(apiArg({ path: "/Café/clip.mp4" })).toBe('{"path":"/Caf\\u00e9/clip.mp4"}');
    expect(sendFolderOf(undefined, "Weekly / shorts")).toBe("/takewon/Weekly - shorts");
    expect(sendFolderOf("/Clients/Acme/", "Weekly shorts")).toBe("/Clients/Acme");
  });
});

describe("connecting Dropbox", () => {
  test("a member links their Dropbox for a refresh token, and Settings shows the account", async () => {
    const setup = await setUp();
    const started = await startLink(setup, setup.owner);
    const asked = new URL(started.url);
    expect(asked.origin + asked.pathname).toBe(`${AUTH}/oauth2/authorize`);
    expect(asked.searchParams.get("token_access_type")).toBe("offline");
    expect(asked.searchParams.get("scope")).toContain("files.content.write");
    // The address registered with Dropbox stays as it was.
    expect(asked.searchParams.get("redirect_uri")).toBe("https://site.test/dropbox/callback");
    expect(await comeBack(setup.t, started, "c1", JORDAN)).toBe("connected");
    const shown = await setup.owner.as.query(api.integrations.dropbox.forTeam, {
      organizationId: setup.team,
    });
    expect(shown?.me).toMatchObject({
      name: "Jordan Lee",
      email: "jordan@salthouse.test",
      autoImport: true,
      teamSpace: false,
      folders: [],
    });
    // The teammate sees who is connected, but not the account's details as their own.
    const other = await setup.member.as.query(api.integrations.dropbox.forTeam, {
      organizationId: setup.team,
    });
    expect(other?.me).toBeNull();
    expect(other?.others).toEqual([{ name: "Jordan Lee", memberName: "Jordan Lee" }]);
    // The tokens sit on the member's own account, encrypted.
    const [linked] = await dropboxAccounts(setup.t);
    expect(linked.userId).toBe(setup.owner.id);
    expect(linked.accessToken).not.toContain("access-c1");
    expect(linked.refreshToken).not.toContain("refresh-c1");
    // It is not one of the member's sign-in accounts in Settings > Security.
    const listed = await setup.t.fetch("/api/auth/list-accounts", {
      method: "GET",
      headers: { cookie: await sessionCookie(setup.owner) },
    });
    expect(listed.status).toBe(200);
    expect(await listed.json()).toEqual([]);
  });

  test("a sign-in that is reused or cancelled changes nothing", async () => {
    const setup = await setUp();
    const started = await startLink(setup, setup.owner);
    expect(await comeBack(setup.t, started, "c1", JORDAN)).toBe("connected");
    // A second use of the same sign-in finds no state left: Better Auth's error page.
    expect(await comeBack(setup.t, started, "c2", JORDAN)).toBeNull();
    const cancelled = await startLink(setup, setup.member);
    const state = new URL(cancelled.url).searchParams.get("state");
    const bounced = await setup.t.fetch(`/dropbox/callback?error=access_denied&state=${state}`, {
      method: "GET",
    });
    const onward = new URL(bounced.headers.get("location")!);
    const back = await setup.t.fetch(onward.pathname + onward.search, {
      method: "GET",
      headers: { cookie: cancelled.cookie },
    });
    expect(new URL(back.headers.get("location")!, "http://x").searchParams.get("dropbox")).toBe(
      "refused",
    );
    expect(await dropboxAccounts(setup.t)).toHaveLength(1);
  });

  test("nobody signs in with Dropbox: it is only linked from Settings", async () => {
    const setup = await setUp();
    const response = await setup.t.fetch("/api/auth/sign-in/social", {
      method: "POST",
      headers: { "content-type": "application/json", origin: "http://localhost:3000" },
      body: JSON.stringify({ provider: "dropbox", callbackURL: "/" }),
    });
    expect(response.status).toBe(400);
  });

  test("one Dropbox belongs to one person on one team", async () => {
    const setup = await setUp();
    expect(await connect(setup)).toBe("connected");
    // Linked to someone else's account already: Better Auth refuses it.
    expect(await connect(setup, setup.member, JORDAN, "c2")).toBe("refused");
    // The same person, on another team: the Dropbox stays with the first team.
    const otherTeam = await addTeam(setup.t, "North Studio");
    await setup.t.run((ctx) =>
      ctx.runMutation(components.betterAuth.adapter.create, {
        input: {
          model: "member",
          data: {
            organizationId: otherTeam,
            userId: setup.owner.id,
            role: "owner",
            createdAt: Date.now(),
          },
        },
      }),
    );
    const again = await startLink(setup, setup.owner, otherTeam);
    expect(await comeBack(setup.t, again, "c3", JORDAN)).toBe("taken");
    expect(await dropboxAccounts(setup.t)).toHaveLength(1);
  });

  test("a Dropbox team account reads from the team space, so team folders show", async () => {
    const setup = await setUp();
    await connect(setup, setup.member, MAYA_TEAM, "m1");
    const shown = await setup.member.as.query(api.integrations.dropbox.forTeam, {
      organizationId: setup.team,
    });
    expect(shown?.me?.teamSpace).toBe(true);
    const folders = await setup.member.as.action(api.integrations.dropboxFolders.browse, {
      organizationId: setup.team,
      path: "",
    });
    expect(folders).toEqual([
      { name: "Marketing", path: "/Marketing", shared: true },
      { name: "Raw footage", path: "/Raw footage", shared: false },
    ]);
    const listing = rpcCalls.find((one) => one.path === "files/list_folder");
    expect(JSON.parse(listing?.root ?? "{}")).toEqual({ ".tag": "root", root: "900" });
  });

  test("an account Dropbox stopped accepting asks to be connected again", async () => {
    const setup = await setUp();
    await connect(setup);
    await expireTokens(setup.t);
    setRefuseRefresh(400);
    await expect(
      setup.owner.as.action(api.integrations.dropboxFolders.browse, {
        organizationId: setup.team,
        path: "",
      }),
    ).rejects.toThrow(/Connect it again/);
    const shown = await setup.owner.as.query(api.integrations.dropbox.forTeam, {
      organizationId: setup.team,
    });
    expect(shown?.me?.needsReconnect).toBe(true);
  });

  test("a 401 on renewal also asks for the account to be connected again", async () => {
    const setup = await setUp();
    await connect(setup);
    await expireTokens(setup.t);
    setRefuseRefresh(401);
    await expect(
      setup.owner.as.action(api.integrations.dropboxFolders.browse, {
        organizationId: setup.team,
        path: "",
      }),
    ).rejects.toThrow(/Connect it again/);
  });

  test("Dropbox being down keeps the sign-in, and the next try renews it", async () => {
    const setup = await setUp();
    await connect(setup);
    await expireTokens(setup.t);
    setRefuseRefresh(503);
    const browse = () =>
      setup.owner.as.action(api.integrations.dropboxFolders.browse, {
        organizationId: setup.team,
        path: "",
      });
    await expect(browse()).rejects.toThrow(/could not be reached/);
    const shown = await setup.owner.as.query(api.integrations.dropbox.forTeam, {
      organizationId: setup.team,
    });
    expect(shown?.me?.needsReconnect).toBeFalsy();
    setRefuseRefresh(false);
    await expect(browse()).resolves.toBeDefined();
  });

  test("a renewal refused for the app's own key keeps the sign-in", async () => {
    // invalid_client means takewon's app key is wrong: connecting again would not fix it.
    const setup = await setUp();
    await connect(setup);
    await expireTokens(setup.t);
    setRefuseRefresh({ status: 401, error: "invalid_client" });
    await expect(browseRoot(setup)).rejects.toThrow(/could not be reached/);
    const shown = await setup.owner.as.query(api.integrations.dropbox.forTeam, {
      organizationId: setup.team,
    });
    expect(shown?.me?.needsReconnect).toBeFalsy();
  });

  test("a renewal Dropbox never answers is given up on before the lease runs out", async () => {
    const setup = await setUp();
    await connect(setup);
    await expireTokens(setup.t);
    setRefuseRefresh("hang");
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const outcome = expect(browseRoot(setup)).rejects.toThrow(/could not be reached/);
      // Once Dropbox has been asked, its answer is waited for 20 seconds, then given up on.
      while (!tokenForms.some((form) => form.get("grant_type") === "refresh_token")) {
        await new Promise((done) => setImmediate(done));
      }
      await vi.advanceTimersByTimeAsync(20_001);
      await outcome;
    } finally {
      vi.useRealTimers();
    }
    const shown = await setup.owner.as.query(api.integrations.dropbox.forTeam, {
      organizationId: setup.team,
    });
    expect(shown?.me?.needsReconnect).toBeFalsy();
  });

  test("Better Auth's own token endpoints are refused for Dropbox", async () => {
    const setup = await setUp();
    await connect(setup);
    await expireTokens(setup.t);
    const [linked] = await dropboxAccounts(setup.t);
    const cookie = await sessionCookie(setup.owner);
    const headers = { cookie, "content-type": "application/json", origin: "http://localhost:3000" };
    const body = JSON.stringify({ accountId: linked._id });
    for (const path of ["/api/auth/refresh-token", "/api/auth/get-access-token"]) {
      const response = await setup.t.fetch(path, { method: "POST", headers, body });
      expect(await response.json()).toMatchObject({ message: /renewed by takewon/ });
    }
    const info = await setup.t.fetch(`/api/auth/account-info?accountId=${linked._id}`, {
      method: "GET",
      headers,
    });
    expect(await info.json()).toMatchObject({ message: /renewed by takewon/ });
    expect(tokenForms.some((form) => form.get("grant_type") === "refresh_token")).toBe(false);
  });

  test("an access token running low is renewed once, however many calls need it", async () => {
    const setup = await setUp();
    await connect(setup);
    await expireTokens(setup.t);
    // The call that waits for the renewal looks again after a short pause.
    vi.useRealTimers();
    const browse = () =>
      setup.owner.as.action(api.integrations.dropboxFolders.browse, {
        organizationId: setup.team,
        path: "",
      });
    await Promise.all([browse(), browse()]);
    const renewals = tokenForms.filter((form) => form.get("grant_type") === "refresh_token");
    expect(renewals).toHaveLength(1);
    expect(renewals[0].get("refresh_token")).toBe("refresh-c1");
  });

  test("disconnecting tells Dropbox and forgets the linked account", async () => {
    const setup = await setUp();
    await connect(setup);
    await setup.owner.as.mutation(api.integrations.dropbox.disconnect, {
      organizationId: setup.team,
    });
    await runScheduled(setup.t);
    expect(rpcCalls.some((one) => one.path === "auth/token/revoke")).toBe(true);
    expect(await dropboxAccounts(setup.t)).toHaveLength(0);
  });
});

describe("watching folders", () => {
  async function watching() {
    const setup = await setUp();
    await connect(setup);
    await setup.owner.as.action(api.integrations.dropboxFolders.addFolder, {
      organizationId: setup.team,
      path: "/Raw footage",
    });
    await setup.owner.as.action(api.integrations.dropboxFolders.addFolder, {
      organizationId: setup.team,
      path: "/Marketing",
    });
    return setup;
  }

  test("several folders can be watched, and one can be let go", async () => {
    const setup = await watching();
    // Watching the same folder again does not add it twice.
    await setup.owner.as.action(api.integrations.dropboxFolders.addFolder, {
      organizationId: setup.team,
      path: "/raw footage",
    });
    const shown = await setup.owner.as.query(api.integrations.dropbox.forTeam, {
      organizationId: setup.team,
    });
    expect(shown?.me?.folders.map((one) => one.path)).toEqual(["/Raw footage", "/Marketing"]);
    await setup.owner.as.mutation(api.integrations.dropbox.removeFolder, {
      folderId: shown!.me!.folders[1]._id,
    });
    const after = await setup.owner.as.query(api.integrations.dropbox.forTeam, {
      organizationId: setup.team,
    });
    expect(after?.me?.folders.map((one) => one.path)).toEqual(["/Raw footage"]);
    // A teammate cannot let go of someone else's folder.
    await expect(
      setup.member.as.mutation(api.integrations.dropbox.removeFolder, {
        folderId: after!.me!.folders[0]._id,
      }),
    ).rejects.toThrow(/someone else/);
  });

  test("a folder that is not in Dropbox is refused", async () => {
    const setup = await setUp();
    await connect(setup);
    await expect(
      setup.owner.as.action(api.integrations.dropboxFolders.addFolder, {
        organizationId: setup.team,
        path: "/Nope",
      }),
    ).rejects.toThrow(/not in Dropbox/);
  });

  test("Dropbox's address check is answered, and an unsigned notice is refused", async () => {
    const setup = await setUp();
    const check = await setup.t.fetch("/dropbox/events?challenge=abc123", { method: "GET" });
    expect(await check.text()).toBe("abc123");
    expect(check.headers.get("x-content-type-options")).toBe("nosniff");
    expect((await notify(setup.t, [JORDAN.account_id], "wrong-secret")).status).toBe(403);
  });

  test("new media in any watched folder or its subfolders comes into Uploads", async () => {
    const setup = await watching();
    setPending([
      file("/Raw footage/Day 1/Interview.mov"),
      file("/Marketing/Logo.png", 40_000),
      file("/Raw footage/Brief.pdf"),
      folder("/Raw footage/Day 2"),
    ]);
    expect((await notify(setup.t, [JORDAN.account_id, "dbid:somebody-else"])).status).toBe(200);
    await runScheduled(setup.t);
    const came = await uploads(setup.t);
    expect(came.map((one) => [one.fileName, one.source, one.contentType]).sort()).toEqual([
      ["Interview.mov", "dropbox", "video/quicktime"],
      ["Logo.png", "dropbox", "image/png"],
    ]);
    // The toolkit was sent a fresh four-hour link, made only as the job went out.
    const links = toolkitCalls.map((one) => one.body.file_url);
    expect(links).toContain(
      `https://dl.dropbox.test/${encodeURIComponent("id:/Raw footage/Day 1/Interview.mov")}`,
    );
    expect(String(toolkitCalls[0].body.filename)).toMatch(new RegExp(`^teams/.+/Uploads/Dropbox/`));
    for (const one of came) expect(one.key).toMatch(/^Uploads\/Dropbox\//);
    // Nothing new: nothing more comes in.
    await notify(setup.t, [JORDAN.account_id]);
    await runScheduled(setup.t);
    expect(await uploads(setup.t)).toHaveLength(2);
  });

  test("the job finishing makes the upload ready; a failed one says why", async () => {
    const setup = await watching();
    setPending([file("/Raw footage/a.mp4"), file("/Raw footage/b.mp4")]);
    gone.add("id:/Raw footage/b.mp4");
    await setup.t.action(internal.integrations.dropbox.sweep, {});
    await runScheduled(setup.t);
    const rows = await imports(setup.t);
    const a = rows.find((one) => one.name === "a.mp4")!;
    const b = rows.find((one) => one.name === "b.mp4")!;
    expect(b.status).toBe("failed");
    expect(b.error).toMatch(/no longer in Dropbox/);
    await setup.t.mutation(internal.automations.jobs.finish, {
      jobId: a.jobId!,
      ok: true,
      result: {},
    });
    const ready = (await uploads(setup.t)).find((one) => one.fileName === "a.mp4");
    expect(ready?.status).toBe("ready");
    expect((await imports(setup.t)).find((one) => one.name === "a.mp4")?.status).toBe("done");
  });

  test("the same file watched twice, or by two people, comes in once", async () => {
    const setup = await watching();
    await connect(setup, setup.member, MAYA_TEAM, "m1");
    await setup.member.as.action(api.integrations.dropboxFolders.addFolder, {
      organizationId: setup.team,
      path: "/Marketing",
    });
    setPending([file("/Marketing/Promo.mp4", 5_000_000, "same-hash")]);
    await setup.t.action(internal.integrations.dropbox.check, {
      connectionId: (await setup.t.run((ctx) => ctx.db.query("dropboxConnections").first()))!._id,
    });
    setPending([
      file("/Marketing/Promo.mp4", 5_000_000, "same-hash"),
      { ...file("/Raw footage/Promo copy.mp4", 5_000_000, "same-hash") },
    ]);
    await notify(setup.t, [MAYA_TEAM.account_id, JORDAN.account_id]);
    await runScheduled(setup.t);
    expect(await uploads(setup.t)).toHaveLength(1);
    expect((await imports(setup.t)).map((one) => one.status).sort()).toEqual([
      "duplicate",
      "importing",
    ]);
  });

  test("bringing a file in leaves the shared line alone; the job is put in line right after", async () => {
    // The line is shared by every team, so an import that wrote to it clashed with other
    // teams' jobs being added at the same moment, and the file was lost.
    const setup = await watching();
    setPending([file("/Marketing/Launch teaser.mp4", 30_000_000)]);
    await setup.t.action(internal.integrations.dropbox.check, {
      connectionId: (await setup.t.run((ctx) => ctx.db.query("dropboxConnections").first()))!._id,
    });
    const jobs = () => setup.t.run((ctx) => ctx.db.query("jobs").collect());
    expect((await jobs()).map((one) => one.queueItemId)).toEqual([undefined]);
    expect(toolkitCalls).toHaveLength(0);
    await runScheduled(setup.t);
    expect(toolkitCalls.map((one) => one.body.file_url)).toEqual([
      `https://dl.dropbox.test/${encodeURIComponent("id:/Marketing/Launch teaser.mp4")}`,
    ]);
  });

  test("switched off, new files wait, and switching on does not bring in what was missed", async () => {
    const setup = await watching();
    await setup.owner.as.mutation(api.integrations.dropbox.setAutoImport, {
      organizationId: setup.team,
      autoImport: false,
    });
    setPending([file("/Raw footage/While off.mp4")]);
    await notify(setup.t, [JORDAN.account_id]);
    await runScheduled(setup.t);
    expect(await uploads(setup.t)).toHaveLength(0);
    await setup.owner.as.mutation(api.integrations.dropbox.setAutoImport, {
      organizationId: setup.team,
      autoImport: true,
    });
    await runScheduled(setup.t);
    await notify(setup.t, [JORDAN.account_id]);
    await runScheduled(setup.t);
    // The skipped file is still listed in Settings, to bring over by hand.
    expect(await uploads(setup.t)).toHaveLength(0);
  });

  test("a folder whose place Dropbox forgot starts again from now", async () => {
    const setup = await watching();
    await setup.t.run(async (ctx) => {
      const one = await ctx.db.query("dropboxFolders").first();
      await ctx.db.patch(one!._id, { cursor: "watch:/stale" });
    });
    await setup.t.action(internal.integrations.dropbox.sweep, {});
    await runScheduled(setup.t);
    const one = await setup.t.run((ctx) => ctx.db.query("dropboxFolders").first());
    expect(one?.cursor).toBe("watch:/Raw footage");
  });

  test("without a toolkit, the file says where it needs to go", async () => {
    const setup = await setUp({ withToolkit: false });
    await connect(setup);
    await setup.owner.as.action(api.integrations.dropboxFolders.addFolder, {
      organizationId: setup.team,
      path: "/Raw footage",
    });
    setPending([file("/Raw footage/a.mp4")]);
    await notify(setup.t, [JORDAN.account_id]);
    await runScheduled(setup.t);
    expect((await imports(setup.t))[0]).toMatchObject({ status: "failed" });
    expect((await imports(setup.t))[0].error).toMatch(/Connect your toolkit/);
  });
});

describe("files already in watched folders", () => {
  test("are listed newest first, and the ticked ones are brought over", async () => {
    const setup = await setUp();
    await connect(setup);
    await setup.owner.as.action(api.integrations.dropboxFolders.addFolder, {
      organizationId: setup.team,
      path: "/Raw footage",
    });
    tree.push(
      { ...file("/Raw footage/Old.mp4"), server_modified: "2026-01-02T00:00:00Z" },
      { ...file("/Raw footage/Day 1/New.wav"), server_modified: "2026-11-01T00:00:00Z" },
      file("/Raw footage/Notes.txt"),
      file("/Elsewhere/Not watched.mp4"),
    );
    const listed = await setup.owner.as.action(api.integrations.dropboxImport.pastFiles, {
      organizationId: setup.team,
    });
    expect(listed.map((one) => [one.name, one.kind, one.brought])).toEqual([
      ["New.wav", "audio", false],
      ["Old.mp4", "video", false],
    ]);
    const outcome = await setup.owner.as.action(api.integrations.dropboxImport.bringOver, {
      organizationId: setup.team,
      // A file outside the watched folders is not brought over, whatever the browser says.
      fileIds: ["id:/Raw footage/Old.mp4", "id:/Elsewhere/Not watched.mp4"],
    });
    expect(outcome).toEqual({ started: 1, skipped: 1 });
    const again = await setup.owner.as.action(api.integrations.dropboxImport.pastFiles, {
      organizationId: setup.team,
    });
    expect(again.find((one) => one.name === "Old.mp4")?.brought).toBe(true);
  });
});

describe("reading the whole Dropbox and bringing folders in", () => {
  test("lists every folder with media right in it, fullest first, with what is new", async () => {
    const setup = await setUp();
    await connect(setup);
    tree.push(
      file("/Raw footage/a.mp4"),
      file("/Raw footage/b.mp4"),
      file("/Raw footage/Day 1/c.wav"),
      file("/Raw footage/Notes.txt"),
      file("/Top.png", 40_000),
      file("/Docs/Plan.pdf"),
    );
    const read = await setup.owner.as.action(api.integrations.dropbox.scan, {
      organizationId: setup.team,
    });
    expect(read.partial).toBe(false);
    expect(read.folders.map((one) => [one.path, one.name, one.files, one.fresh])).toEqual([
      ["/Raw footage", "Raw footage", 2, 2],
      ["/", "Dropbox", 1, 1],
      ["/Raw footage/Day 1", "Day 1", 1, 1],
    ]);
    // The whole Dropbox was read in one listing from the top.
    const listing = rpcCalls.find((one) => one.path === "files/list_folder");
    expect(listing?.body).toMatchObject({ path: "", recursive: true });
  });

  test("ticked folders are watched and what is in them now comes in, nothing else", async () => {
    const setup = await setUp();
    await connect(setup);
    tree.push(
      folder("/Raw footage"),
      file("/Raw footage/a.mp4"),
      file("/Raw footage/b.mp4"),
      file("/Raw footage/Day 1/c.wav"),
      file("/Elsewhere/d.mp4"),
    );
    const outcome = await setup.owner.as.action(api.integrations.dropbox.pullIn, {
      organizationId: setup.team,
      paths: ["/Raw footage"],
    });
    expect(outcome).toEqual({ watching: 1, started: 2, more: false });
    await runScheduled(setup.t);
    expect((await uploads(setup.t)).map((one) => one.fileName).sort()).toEqual(["a.mp4", "b.mp4"]);
    const shown = await setup.owner.as.query(api.integrations.dropbox.forTeam, {
      organizationId: setup.team,
    });
    expect(shown?.me?.folders.map((one) => [one.path, one.recursive])).toEqual([
      ["/Raw footage", false],
    ]);
    const read = await setup.owner.as.action(api.integrations.dropbox.scan, {
      organizationId: setup.team,
    });
    expect(read.folders.find((one) => one.path === "/Raw footage")).toMatchObject({
      watched: true,
      fresh: 0,
    });
    // Later, a new file right in the folder comes in; one in a folder inside it does not.
    setPending([file("/Raw footage/e.mp4"), file("/Raw footage/Day 2/f.mp4")]);
    await notify(setup.t, [JORDAN.account_id]);
    await runScheduled(setup.t);
    expect((await uploads(setup.t)).map((one) => one.fileName).sort()).toEqual([
      "a.mp4",
      "b.mp4",
      "e.mp4",
    ]);
    // Pressing again brings nothing twice.
    expect(
      await setup.owner.as.action(api.integrations.dropbox.pullIn, {
        organizationId: setup.team,
        paths: ["/Raw footage"],
      }),
    ).toEqual({ watching: 1, started: 0, more: false });
  });

  test("a folder that is gone, or someone without Dropbox, is refused", async () => {
    const setup = await setUp();
    await connect(setup);
    await expect(
      setup.owner.as.action(api.integrations.dropbox.pullIn, {
        organizationId: setup.team,
        paths: ["/Nope"],
      }),
    ).rejects.toThrow(/not in your Dropbox/);
    await expect(
      setup.member.as.action(api.integrations.dropbox.scan, { organizationId: setup.team }),
    ).rejects.toThrow(/Connect your Dropbox first/);
  });
});
