import { describe, expect, test, vi } from "vitest";
import type { Id } from "../_generated/dataModel";
import { agentToken } from "../agent/agentToken.testkit";
import { setUp, rpc, MODERN_META, modern, call } from "./mcp.testkit";

describe("the MCP server", () => {
  test("answers only agents that signed in: no token, a made-up one or an old-style key is turned away", async () => {
    const { t, key } = await setUp();
    for (const sent of [null, "madeup", "takewon_0123456789abcdefghijklmnopqrstuvwxyzABCDEF"]) {
      const turned = await rpc(t, sent, "tools/list");
      expect(turned.status).toBe(401);
      expect(JSON.stringify(turned.body)).not.toMatch(/key/i);
    }
    expect((await rpc(t, key, "tools/list")).status).toBe(200);
  });

  test("says hello in the protocol version the client asks for, and lists its tools", async () => {
    const { t, key } = await setUp();
    const hello = await rpc(t, key, "initialize", {
      protocolVersion: "2025-03-26",
      capabilities: {},
      clientInfo: { name: "test", version: "1" },
    });
    expect(hello.body.result).toMatchObject({
      protocolVersion: "2025-03-26",
      capabilities: { tools: {} },
      serverInfo: { name: "takewon", title: "takewon" },
    });
    const notified = await t.fetch("/mcp", {
      method: "POST",
      headers: {
        authorization: `Bearer ${key}`,
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
      },
      body: JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }),
    });
    expect(notified.status).toBe(202);
    const listed = await rpc(t, key, "tools/list");
    const names = (
      listed.body.result.tools as { name: string; annotations: { readOnlyHint: boolean } }[]
    ).map((tool) => [tool.name, tool.annotations.readOnlyHint]);
    expect(names).toEqual([
      ["list_automations", true],
      ["describe_automation", true],
      ["list_step_types", true],
      ["describe_step_type", true],
      ["create_automation", false],
      ["set_up_follow_on", false],
      ["change_automation", false],
      ["publish_automation", false],
      ["switch_automation", false],
      ["list_uploads", true],
      ["start_automation", false],
      ["check_run", true],
      ["list_runs", true],
      ["list_approvals", true],
      ["decide_approval", false],
      ["list_workflows", true],
      ["set_up_workflow", false],
      ["switch_workflow", false],
      ["list_projects", true],
      ["read_storyboard", true],
      ["write_storyboard", false],
      ["storyboard_from_upload", false],
      ["match_storyboard_takes", false],
      ["make_storyboard_video", false],
      ["make_carousel", false],
      ["check_carousel", true],
      ["search_styles", true],
      ["get_style", true],
      ["preview_style", false],
      ["check_style_preview", true],
      ["draft_style", false],
      ["draft_edit_style", false],
      ["ask_for_help", false],
    ]);
    // Directories ask for explicit hints: anything that changes, stops or sends counts as
    // destructive; only adding a new draft is not.
    const hints = (
      listed.body.result.tools as {
        name: string;
        annotations: Record<string, boolean>;
      }[]
    ).map(({ name, annotations }) => [
      name,
      annotations.readOnlyHint,
      annotations.destructiveHint,
      annotations.openWorldHint,
    ]);
    for (const [, readOnly, destructive] of hints) {
      expect(typeof destructive).toBe("boolean");
      if (readOnly) expect(destructive).toBe(false);
    }
    // Only the tools that read a link the person gives reach outside takewon.
    expect(hints.filter(([, , , openWorld]) => openWorld).map(([name]) => name)).toEqual([
      "start_automation",
      "make_carousel",
    ]);
    expect(
      hints.filter(([, readOnly, destructive]) => !readOnly && !destructive).map(([name]) => name),
    ).toEqual([
      "create_automation",
      "set_up_follow_on",
      "storyboard_from_upload",
      "make_storyboard_video",
      "make_carousel",
      "preview_style",
      "draft_style",
      "draft_edit_style",
    ]);
    // Directories bar connectors that make images, video or audio with AI models: takewon
    // edits the team's own recordings, and its words must say so.
    const described = listed.body.result.tools as { name: string; description: string }[];
    for (const { description } of described) {
      expect(description).not.toMatch(/generat/i);
    }
    expect(described.find(({ name }) => name === "draft_style")?.description).toContain(
      "it does not create video or pictures",
    );
    expect(hello.body.result.instructions).not.toMatch(/generat|writes a new motion graphic/i);
    // ChatGPT offered to make a picture itself and "animate" it with Image to video.
    expect(hello.body.result.instructions).toContain(
      "it does not make new video, images, voices or music",
    );
    expect(hello.body.result.instructions).toContain("does not post to social networks");
    expect(hello.body.result.capabilities.extensions).toEqual({
      "io.modelcontextprotocol/ui": { mimeTypes: ["text/html;profile=mcp-app"] },
      "io.modelcontextprotocol/skills": { directoryRead: true },
    });
  });

  test("finds effects in the Style Library, reads one, and says how its preview is going", async () => {
    const { t, team, owner, key } = await setUp();
    const found = await call(t, key, "search_styles", { query: "lower third", limit: 2 });
    expect(found.isError).toBe(false);
    expect(found.data.entries[0]).toMatchObject({
      id: "builtin:piece/lower_third",
      owner: "takewon",
      address: expect.stringContaining("/effects/view?id=builtin%3Apiece%2Flower_third"),
    });
    const read = await call(t, key, "get_style", { id: "builtin:piece/lower_third" });
    expect(read.data).toMatchObject({ can_preview: true, when_not_to: expect.any(String) });
    expect(await call(t, key, "get_style", { id: "builtin:piece/nothing" })).toMatchObject({
      isError: true,
      text: expect.stringMatching(/no builtin:piece\/nothing/),
    });
    expect(
      (await call(t, key, "check_style_preview", { id: "builtin:piece/lower_third" })).data,
    ).toMatchObject({ status: "none" });
    // The team has no video yet, so the preview is refused with what to do.
    expect(await call(t, key, "preview_style", { id: "builtin:sound/pop" })).toMatchObject({
      isError: true,
      text: expect.stringMatching(/Upload a video first/),
    });
    await t.run((ctx) =>
      ctx.db.insert("uploads", {
        organizationId: team,
        key: "uploads/abc/talk.mp4",
        fileName: "Talk.mp4",
        contentType: "video/mp4",
        size: 1000,
        status: "ready",
        createdBy: owner.id,
        details: { duration: 60, width: 1080, height: 1920, hasVideo: true },
      }),
    );
    // Hold the preview job, which would fail here with no toolkit, while its state is read.
    vi.useFakeTimers({ toFake: ["setTimeout"] });
    expect((await call(t, key, "preview_style", { id: "builtin:sound/pop" })).data).toMatchObject({
      status: "working",
      address: expect.stringContaining("/effects/view?id="),
    });
    expect(
      (await call(t, key, "check_style_preview", { id: "builtin:sound/pop" })).data,
    ).toMatchObject({ status: "working", on: "Talk.mp4" });
    vi.useRealTimers();
  });

  test("drafts a new effect that waits for a person to approve it", async () => {
    const { t, key } = await setUp();
    const html = "<style>.t{}</style><div class='t'>{{title}}</div>";
    const drafted = await call(t, key, "draft_style", {
      name: "Price Tag",
      summary: "A price on a tag.",
      when_to_use: "When a price is said.",
      html,
      fields: [{ name: "title", kind: "text", default: "$49" }],
    });
    expect(drafted.isError).toBe(false);
    expect(drafted.data).toMatchObject({
      name: "Price Tag",
      status: "draft",
      address: expect.stringContaining("/effects/view?id=saved%3A"),
    });
    const read = await call(t, key, "get_style", { id: drafted.data.id });
    expect(read.data).toMatchObject({ draft: true, can_preview: true });
    expect(
      await call(t, key, "draft_style", {
        name: "Bad",
        summary: "x",
        when_to_use: "x",
        html: `${html}<script>x()</script>`,
        fields: [{ name: "title" }],
      }),
    ).toMatchObject({ isError: true, text: expect.stringMatching(/no scripts/) });
  });

  test("drafts an edit style from a description, checked like takewon's own", async () => {
    const { t, key } = await setUp();
    const drafted = await call(t, key, "draft_edit_style", {
      name: "Quiet Morning",
      summary: "Gentle cuts, karaoke captions and a warm grade.",
      when_to_use: "Slow sit-down videos.",
      pace: "gentle",
      captions: "Karaoke",
      graphics: "builtin:motion_preset/calm-creator",
      grade: { warmth: 0.3 },
      music: true,
    });
    expect(drafted.isError).toBe(false);
    expect(drafted.data).toMatchObject({
      name: "Quiet Morning",
      status: "draft",
      address: expect.stringContaining("/effects/view?id=saved%3A"),
    });
    const read = await call(t, key, "get_style", { id: drafted.data.id });
    expect(read.data).toMatchObject({ kind: "Edit style", draft: true });
    expect(
      await call(t, key, "draft_edit_style", {
        name: "Odd",
        summary: "x",
        when_to_use: "x",
        graphics: "spinning-cube",
      }),
    ).toMatchObject({ isError: true, text: expect.stringMatching(/not a motion style/) });
  });

  test("draws a carousel from slides written as text, from a file in the Library", async () => {
    const { t, team, owner, key } = await setUp();
    await t.run((ctx) =>
      ctx.db.insert("libraryItems", {
        organizationId: team,
        shortId: "V3",
        kind: "video",
        source: "upload",
        title: "Episode 9",
        searchText: "V3 Episode 9",
        tags: [],
        createdBy: owner.id,
      }),
    );
    const refused = await call(t, key, "make_carousel", { slides: "List: Nothing" });
    expect(refused).toMatchObject({ isError: true, text: expect.stringMatching(/no points/) });
    const missing = await call(t, key, "make_carousel", { slides: "Hook: Hi", from: "V404" });
    expect(missing).toMatchObject({ isError: true, text: expect.stringMatching(/no file V404/) });

    // Hold the drawing job, which would fail here with no toolkit, while its state is read.
    vi.useFakeTimers({ toFake: ["setTimeout"] });
    const made = await call(t, key, "make_carousel", {
      slides: "Hook: Charge more\n\nAsk first\n\nCTA: Follow",
      layout: "notebook",
      size: "1:1",
      from: "V3",
    });
    expect(made.isError).toBe(false);
    expect(made.data.status).toBe("drawing");
    const job = await t.run((ctx) => ctx.db.get(made.data.job_id as Id<"jobs">));
    expect(job?.input).toMatchObject({ layout: "notebook", size: "1:1" });
    expect(job?.carouselFor?.title).toBe("Episode 9");
    expect((await call(t, key, "check_carousel", { job_id: made.data.job_id })).data).toEqual({
      status: "drawing",
    });
    expect(await call(t, key, "check_carousel", { job_id: "nonsense" })).toMatchObject({
      isError: true,
      text: expect.stringMatching(/no such carousel/),
    });
    vi.useRealTimers();
  });

  test("asks takewon support as the person, filed under the category given", async () => {
    const { t, key } = await setUp();
    const asked = await call(t, key, "ask_for_help", {
      subject: "The Clips step keeps failing",
      message: "Weekly clips failed twice on episode 12.",
      category: "automations",
    });
    expect(asked.isError).toBe(false);
    expect(asked.data).toMatchObject({
      number: 1,
      address: expect.stringMatching(/\/help\?ticket=/),
    });
    const ticket = await t.run(async (ctx) => {
      const { support } = await import("../lib/support");
      return (await support.listByStatus(ctx, "open"))[0];
    });
    expect(ticket).toMatchObject({
      subject: "The Clips step keeps failing",
      requesterName: "Maya Ortiz",
      category: "automations",
      via: "mcp",
    });
    const empty = await call(t, key, "ask_for_help", {
      subject: " ",
      message: "x",
      category: "other",
    });
    expect(empty).toMatchObject({ isError: true, text: expect.stringMatching(/subject/) });
  });

  test("lists the team's automations and uploads, and only the team's", async () => {
    const { t, other, otherTeam, automationId, uploadId, key } = await setUp();
    const automations = await call(t, key, "list_automations");
    expect(automations.data).toEqual([
      expect.objectContaining({
        automation_id: automationId,
        name: "Weekly clips",
        on: false,
        starts_with: "A new upload",
        latest_run: null,
      }),
    ]);
    const uploads = await call(t, key, "list_uploads");
    expect(uploads.data).toEqual([
      expect.objectContaining({ upload_id: uploadId, name: "episode 12.mp4" }),
    ]);
    const otherKey = await agentToken(t, other, otherTeam);
    expect((await call(t, otherKey, "list_automations")).data).toEqual([]);
    const reach = await call(t, otherKey, "start_automation", { automation_id: automationId });
    expect(reach).toMatchObject({
      isError: true,
      text: expect.stringMatching(/no automation with that id/),
    });
  });

  test("starts an automation on an upload, and check_run follows it to its finished files", async () => {
    const { t, automationId, uploadId, key } = await setUp();
    const started = await call(t, key, "start_automation", {
      automation_id: automationId,
      upload_id: uploadId,
    });
    expect(started.isError).toBe(false);
    const runId = started.data.run_id as Id<"runs">;
    const run = await t.run((ctx) => ctx.db.get(runId));
    expect(run).toMatchObject({
      triggerKind: "manual",
      trigger: { file_url: `upload:${uploadId}` },
    });

    let checked = await call(t, key, "check_run", { run_id: runId });
    expect(checked.data).toMatchObject({ status: "running", automation: "Weekly clips" });
    expect(checked.data.steps.map((step: { step: string }) => step.step)).toEqual([
      "Trim video",
      "Caption video",
    ]);

    await t.run(async (ctx) => {
      const steps = await ctx.db
        .query("runSteps")
        .withIndex("by_run", (q) => q.eq("runId", runId))
        .collect();
      for (const step of steps) {
        await ctx.db.patch(step._id, {
          status: "done",
          outputs: [`https://files.example/${step.nodeId}.mp4`],
        });
      }
      await ctx.db.patch(runId, { status: "done", finishedAt: Date.now() });
    });
    checked = await call(t, key, "check_run", { run_id: runId });
    expect(checked.data).toMatchObject({
      status: "done",
      files: ["caption.mp4"],
    });

    const runs = await call(t, key, "list_runs", { automation_id: automationId });
    expect(runs.data).toEqual([expect.objectContaining({ run_id: runId, status: "done" })]);
  });

  test("says in plain words when a file link or upload is not right", async () => {
    const { t, automationId, key } = await setUp();
    expect(
      await call(t, key, "start_automation", { automation_id: automationId, file_url: "ftp://x" }),
    ).toMatchObject({ isError: true, text: expect.stringMatching(/https:\/\//) });
    expect(
      await call(t, key, "start_automation", { automation_id: automationId, upload_id: "nope" }),
    ).toMatchObject({ isError: true, text: expect.stringMatching(/no upload/) });
    expect(await call(t, key, "check_run", { run_id: "nope" })).toMatchObject({ isError: true });
  });

  test("answers an unknown method with a protocol error, and GET with 405", async () => {
    const { t, key } = await setUp();
    expect((await rpc(t, key, "sampling/createMessage")).body.error.code).toBe(-32601);
    const unknown = await modern(t, key, "sampling/createMessage");
    expect(unknown).toMatchObject({ status: 404, body: { error: { code: -32601 } } });
    const got = await t.fetch("/mcp", {
      method: "GET",
      headers: { authorization: `Bearer ${key}` },
    });
    expect(got.status).toBe(405);
  });
});

describe("the 2026-07-28 protocol", () => {
  test("discover names the version, capabilities and both extensions, with server info", async () => {
    const { t, key } = await setUp();
    const found = await modern(t, key, "server/discover");
    expect(found.status).toBe(200);
    expect(found.body.result).toMatchObject({
      resultType: "complete",
      supportedVersions: ["2026-07-28"],
      capabilities: {
        tools: {},
        resources: {},
        extensions: {
          "io.modelcontextprotocol/ui": { mimeTypes: ["text/html;profile=mcp-app"] },
          "io.modelcontextprotocol/skills": {},
        },
      },
      instructions: expect.stringContaining("content-automations skill"),
      _meta: { "io.modelcontextprotocol/serverInfo": { name: "takewon" } },
    });
  });

  test("refuses an unknown version with the versions it has, and headers that disagree", async () => {
    const { t, key } = await setUp();
    const response = await t.fetch("/mcp", {
      method: "POST",
      headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/list",
        params: {
          _meta: { ...MODERN_META, "io.modelcontextprotocol/protocolVersion": "1900-01-01" },
        },
      }),
    });
    expect(response.status).toBe(400);
    expect((await response.json()).error).toMatchObject({
      code: -32022,
      data: {
        requested: "1900-01-01",
        // 2025 versions are agreed in initialize, so the 2026-07-28 refusal names only these.
        supported: ["2026-07-28"],
      },
    });
    const mismatched = await modern(t, key, "tools/list", {}, { "mcp-method": "tools/call" });
    expect(mismatched).toMatchObject({ status: 400, body: { error: { code: -32020 } } });
  });

  test("links the run tools to the run page for clients with MCP Apps, and serves the page", async () => {
    const { t, key } = await setUp();
    const listed = await modern(t, key, "tools/list");
    const tools = listed.body.result.tools as {
      name: string;
      _meta?: { ui?: { resourceUri: string } };
    }[];
    const withPage = tools.filter((tool) => tool._meta?.ui).map((tool) => tool.name);
    expect(withPage).toEqual(["start_automation", "check_run", "list_approvals"]);
    expect(listed.body.result).toMatchObject({ ttlMs: expect.any(Number), resultType: "complete" });

    const page = await modern(t, key, "resources/read", { uri: "ui://takewon/run.html" });
    expect(page.body.result.contents[0]).toMatchObject({
      uri: "ui://takewon/run.html",
      mimeType: "text/html;profile=mcp-app",
      text: expect.stringContaining("ui/initialize"),
    });
  });

  test("hands out the content-automations skill, with digests that match its files", async () => {
    const { t, key } = await setUp();
    const listed = await modern(t, key, "skills/list");
    const [skill] = listed.body.result.skills;
    expect(skill).toMatchObject({
      uri: "skill://content-automations/SKILL.md",
      frontmatter: { name: "content-automations" },
    });
    const read = await modern(t, key, "resources/read", { uri: skill.uri });
    const text = read.body.result.contents[0].text as string;
    expect(text.startsWith("---\nname: content-automations\n")).toBe(true);
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
    const hex = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
    expect(skill.resources).toEqual([
      { uri: skill.uri, digest: `sha256:${hex}`, size: new TextEncoder().encode(text).length },
    ]);
    const got = await modern(t, key, "skills/get", { uri: skill.uri });
    expect(got.body.result.skill.uri).toBe(skill.uri);
    const missing = await modern(t, key, "skills/get", { uri: "skill://nope/SKILL.md" });
    expect(missing.body.error.code).toBe(-32602);
  });
});
