import { describe, expect, test, vi } from "vitest";
import { api } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { agentToken } from "../agent/agentToken.testkit";
import { startRun } from "../lib/runStart";
import { type Backend, setUp, modern, call, asClient } from "./mcp.testkit";

describe("the run page", () => {
  test("loads nothing from the team's storage", async () => {
    const { t, key } = await setUp();
    const page = await modern(t, key, "resources/read", { uri: "ui://takewon/run.html" });
    expect(page.body.result.contents[0]._meta.ui.csp.resourceDomains).toBeUndefined();
    const html: string = page.body.result.contents[0].text;
    const script = /<script>([\s\S]*)<\/script>/.exec(html)?.[1] ?? "";
    expect(script).toContain("function fileList(names");
    expect(() => new Function(script)).not.toThrow();
  });
});

describe("prompts, file links, result shapes and icons", () => {
  test("offers slash prompts, and fills one in from what the person gave", async () => {
    const { t, key } = await setUp();
    const discovered = await asClient(t, key, {}, "server/discover");
    expect(discovered.body.result.capabilities.prompts).toEqual({ listChanged: false });
    const listed = await asClient(t, key, {}, "prompts/list");
    expect(listed.body.result.prompts.map((prompt: { name: string }) => prompt.name)).toEqual([
      "whats_waiting",
      "run_automation",
      "build_automation",
      "how_runs_went",
    ]);
    expect(listed.body.result).toMatchObject({ ttlMs: expect.any(Number), cacheScope: "private" });
    expect(listed.body.result.prompts[0].icons[0].mimeType).toBe("image/svg+xml");

    const got = await asClient(t, key, {}, "prompts/get", {
      name: "run_automation",
      arguments: { automation: "Weekly clips" },
    });
    expect(got.body.result.messages).toEqual([
      {
        role: "user",
        content: {
          type: "text",
          text: expect.stringContaining('"Weekly clips" on a file: ask me which one'),
        },
      },
    ]);
    const missing = await asClient(t, key, {}, "prompts/get", { name: "build_automation" });
    expect(missing.body.error).toMatchObject({
      code: -32602,
      message: "goal is needed for build_automation.",
    });
    const unknown = await asClient(t, key, {}, "prompts/get", { name: "nope" });
    expect(unknown.body.error.code).toBe(-32602);
  });

  test("every tool has an icon, and the main ones say the shape of what they return", async () => {
    const { t, key } = await setUp();
    const { body } = await asClient(t, key, {}, "tools/list");
    const tools = body.result.tools as {
      name: string;
      icons: { src: string; theme: string }[];
      outputSchema?: { properties: Record<string, unknown> };
    }[];
    for (const tool of tools) {
      expect(tool.icons.map((each) => each.theme)).toEqual(["light", "dark"]);
      expect(atob(tool.icons[0].src.split(",")[1])).toMatch(/^<svg /);
    }
    const byName = new Map(tools.map((tool) => [tool.name, tool]));
    expect(Object.keys(byName.get("check_run")!.outputSchema!.properties)).toEqual(
      expect.arrayContaining(["run_id", "status", "steps", "files", "approval"]),
    );
    expect(byName.get("list_runs")!.outputSchema!.properties.items).toBeDefined();
  });

  test("a finished run's files come back as file links too", async () => {
    const { t, automationId, uploadId, key } = await setUp();
    const started = await call(t, key, "start_automation", {
      automation_id: automationId,
      upload_id: uploadId,
    });
    const runId = started.data.run_id as Id<"runs">;
    await t.run(async (ctx) => {
      const steps = await ctx.db
        .query("runSteps")
        .withIndex("by_run", (q) => q.eq("runId", runId))
        .collect();
      for (const step of steps) {
        await ctx.db.patch(step._id, {
          status: "done",
          outputs: [`https://files.example/clips/episode%2012-${step.nodeId}.mp4`],
        });
      }
      await ctx.db.patch(runId, { status: "done", finishedAt: Date.now() });
    });
    const { body } = await asClient(t, key, {}, "tools/call", {
      name: "check_run",
      arguments: { run_id: runId },
    });
    // Only the file's name reaches the chat: a link to the file would let anyone holding it
    // download it.
    expect(body.result.content).toHaveLength(1);
    expect(JSON.stringify(body.result)).not.toContain("files.example");
    expect(body.result.structuredContent.files).toEqual(["episode 12-caption.mp4"]);
  });
});

describe("autocomplete, attachable automations and runs, events and the server card", () => {
  test("suggests the team's automation names and uploads as a prompt is filled in", async () => {
    const { t, key } = await setUp();
    const discovered = await asClient(t, key, {}, "server/discover");
    expect(discovered.body.result.capabilities.completions).toEqual({});
    const named = await asClient(t, key, {}, "completion/complete", {
      ref: { type: "ref/prompt", name: "run_automation" },
      argument: { name: "automation", value: "week" },
    });
    expect(named.body.result.completion).toEqual({
      values: ["Weekly clips"],
      total: 1,
      hasMore: false,
    });
    const file = await asClient(t, key, {}, "completion/complete", {
      ref: { type: "ref/prompt", name: "run_automation" },
      argument: { name: "file", value: "12" },
    });
    expect(file.body.result.completion.values).toEqual(["episode 12.mp4"]);
    const none = await asClient(t, key, {}, "completion/complete", {
      ref: { type: "ref/prompt", name: "whats_waiting" },
      argument: { name: "anything", value: "" },
    });
    expect(none.body.result.completion.values).toEqual([]);
  });

  test("lists the team's automations to attach, and reads an automation or a run", async () => {
    const { t, key, automationId, uploadId, other, otherTeam } = await setUp();
    const listed = await asClient(t, key, {}, "resources/list");
    expect(listed.body.result.resources).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          uri: `takewon://automations/${automationId}`,
          name: "Weekly clips",
          description: "Automation. Starts with: a new upload.",
        }),
      ]),
    );
    expect(listed.body.result.ttlMs).toBe(0);
    const templates = await asClient(t, key, {}, "resources/templates/list");
    expect(
      templates.body.result.resourceTemplates.map(
        (each: { uriTemplate: string }) => each.uriTemplate,
      ),
    ).toEqual([
      // The skill files' template, which the SDK's skills catalog serves them from.
      "skill://{+path}",
      "takewon://automations/{automation_id}",
      "takewon://runs/{run_id}",
    ]);

    const read = await asClient(t, key, {}, "resources/read", {
      uri: `takewon://automations/${automationId}`,
    });
    expect(JSON.parse(read.body.result.contents[0].text)).toMatchObject({
      automation_id: automationId,
      name: "Weekly clips",
    });
    const started = await call(t, key, "start_automation", {
      automation_id: automationId,
      upload_id: uploadId,
    });
    const run = await asClient(t, key, {}, "resources/read", {
      uri: `takewon://runs/${started.data.run_id}`,
    });
    expect(JSON.parse(run.body.result.contents[0].text)).toMatchObject({ status: "running" });
    const ids = await asClient(t, key, {}, "completion/complete", {
      ref: { type: "ref/resource", uri: "takewon://automations/{automation_id}" },
      argument: { name: "automation_id", value: "weekly" },
    });
    expect(ids.body.result.completion.values).toEqual([automationId]);

    // Another team's key reads nothing of this team's.
    const theirs = { key: await agentToken(t, other, otherTeam) };
    const refused = await asClient(t, theirs.key, {}, "resources/read", {
      uri: `takewon://automations/${automationId}`,
    });
    expect(refused.body.error).toMatchObject({ code: -32602 });
  });

  test("polls for finished runs and waiting approvals from a cursor, for the team only", async () => {
    const { t, key, automationId, uploadId, other, otherTeam } = await setUp();
    const discovered = await asClient(t, key, {}, "server/discover");
    expect(
      discovered.body.result.capabilities.extensions["io.modelcontextprotocol/events"],
    ).toEqual({});
    const types = await asClient(t, key, {}, "events/list");
    expect(types.body.result.events).toEqual([
      expect.objectContaining({ name: "run.finished", delivery: ["poll"] }),
      expect.objectContaining({ name: "approval.waiting", delivery: ["poll"] }),
    ]);

    const start = await asClient(t, key, {}, "events/poll", { name: "run.finished", cursor: null });
    expect(start.body.result).toMatchObject({
      events: [],
      cursor: expect.stringMatching(/^t:\d+$/),
      hasMore: false,
      truncated: false,
      nextPollMs: 30000,
    });
    const started = await call(t, key, "start_automation", {
      automation_id: automationId,
      upload_id: uploadId,
    });
    const runId = started.data.run_id as Id<"runs">;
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
      await ctx.db.patch(runId, { status: "done", finishedAt: Date.now() + 5 });
    });
    const polled = await asClient(t, key, {}, "events/poll", {
      name: "run.finished",
      cursor: start.body.result.cursor,
    });
    expect(polled.body.result.events).toEqual([
      expect.objectContaining({
        eventId: `${runId}:done`,
        name: "run.finished",
        data: expect.objectContaining({
          run_id: runId,
          status: "done",
          files: ["caption.mp4"],
        }),
      }),
    ]);
    const again = await asClient(t, key, {}, "events/poll", {
      name: "run.finished",
      cursor: polled.body.result.cursor,
    });
    expect(again.body.result.events).toEqual([]);

    // Another team polling from the same moment sees none of it.
    const theirs = { key: await agentToken(t, other, otherTeam) };
    const elsewhere = await asClient(t, theirs.key, {}, "events/poll", {
      name: "run.finished",
      cursor: start.body.result.cursor,
    });
    expect(elsewhere.body.result.events).toEqual([]);

    const unknown = await asClient(t, key, {}, "events/poll", { name: "nope", cursor: null });
    expect(unknown.body.error.code).toBe(-32023);
    const webhook = await asClient(t, key, {}, "events/subscribe", {
      name: "run.finished",
      delivery: { mode: "webhook", url: "https://hooks.example/takewon", secret: "whsec_test" },
    });
    expect(webhook.body.error.code).toBe(-32026);
    const forged = await asClient(t, key, {}, "events/poll", {
      name: "run.finished",
      cursor: "anything",
    });
    expect(forged.body.error.code).toBe(-32602);
  });

  test("tells who should decide when a run starts waiting for an approval", async () => {
    const { t, key, owner, team } = await setUp();
    const start = await asClient(t, key, {}, "events/poll", {
      name: "approval.waiting",
      cursor: null,
    });
    await t.run(async (ctx) => {
      const id = await ctx.db.insert("automations", {
        organizationId: team,
        name: "Client ads",
        enabled: true,
        trigger: { kind: "webhook" },
        nodes: [{ id: "approval", kind: "approval", input: {}, position: { x: 0, y: 0 } }],
        edges: [],
        hookToken: "token-3",
        nextRunAt: null,
        createdBy: owner.id,
        updatedAt: Date.now(),
      });
      const automation = await ctx.db.get(id);
      const started = await startRun(
        ctx,
        automation!,
        "webhook",
        { file_url: "https://files.example/ad.mp4" },
        null,
      );
      if (!started.ok) throw new Error(started.message);
      const [step] = await ctx.db
        .query("runSteps")
        .withIndex("by_run", (q) => q.eq("runId", started.runId))
        .collect();
      await ctx.db.patch(step._id, { startedAt: Date.now() + 5 });
    });
    const polled = await asClient(t, key, {}, "events/poll", {
      name: "approval.waiting",
      cursor: start.body.result.cursor,
    });
    expect(polled.body.result.events).toEqual([
      expect.objectContaining({
        name: "approval.waiting",
        data: expect.objectContaining({
          automation: "Client ads",
          you_may_decide: true,
          files: ["ad.mp4"],
        }),
      }),
    ]);
  });

  test("serves a public server card that names the server and where to reach it", async () => {
    const { t } = await setUp();
    const response = await t.fetch("/mcp/server-card", { method: "GET" });
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("application/mcp-server-card+json");
    expect(response.headers.get("access-control-allow-origin")).toBe("*");
    const card = await response.json();
    expect(card).toMatchObject({
      $schema: "https://static.modelcontextprotocol.io/schemas/v1/server-card.schema.json",
      name: "com.takewon/takewon",
      title: "takewon",
      version: expect.any(String),
      description: expect.stringContaining("Your content, social media ready."),
      remotes: [
        {
          type: "streamable-http",
          url: expect.stringMatching(/\/mcp$/),
          supportedProtocolVersions: expect.arrayContaining(["2026-07-28"]),
        },
      ],
    });
    expect(card.name).toMatch(/^[a-zA-Z0-9.-]+\/[a-zA-Z0-9._-]+$/);
  });

  test("serves ChatGPT's domain challenge only once its token is set", async () => {
    const { t } = await setUp();
    const before = await t.fetch("/.well-known/openai-apps-challenge", { method: "GET" });
    expect(before.status).toBe(404);
    vi.stubEnv("OPENAI_APPS_CHALLENGE", " token-123\n");
    try {
      const after = await t.fetch("/.well-known/openai-apps-challenge", { method: "GET" });
      expect(after.status).toBe(200);
      expect(after.headers.get("content-type")).toMatch(/^text\/plain/);
      expect(await after.text()).toBe("token-123");
    } finally {
      vi.unstubAllEnvs();
    }
  });
});

describe("storyboards over MCP", () => {
  const SCRIPT = [
    "## Open",
    "[Full Screen] I have never known how to code.",
    "[Panel · Graphic] In 39 days we merged 881 changes.",
  ].join("\n");

  /** A recording in the Library with its words in, said from the start. */
  const recording = (t: Backend, team: string, owner: { id: string }, text: string) =>
    t.run(async (ctx) => {
      const uploadId = await ctx.db.insert("uploads", {
        organizationId: team,
        key: "uploads/take.mp4",
        fileName: "take.mp4",
        contentType: "video/mp4",
        size: 10,
        status: "ready",
        createdBy: owner.id,
      });
      const itemId = await ctx.db.insert("libraryItems", {
        organizationId: team,
        kind: "video",
        source: "upload",
        title: "take.mp4",
        key: "uploads/take.mp4",
        uploadId,
        shortId: "V7",
        tags: [],
        searchText: "take.mp4",
        createdBy: owner.id,
        details: { duration: 30 },
        transcript: { status: "ready", at: 1 },
      });
      const words = text.split(" ").map((word, index) => ({
        t: word,
        s: index * 0.4,
        e: index * 0.4 + 0.32,
      }));
      await ctx.db.insert("transcriptPieces", {
        organizationId: team,
        itemId,
        start: 0,
        end: words.at(-1)!.e,
        text,
        words,
      });
      return uploadId;
    });

  test("lists projects, writes a storyboard from a script and reads it back", async () => {
    const { t, team, owner, key } = await setUp();
    const projectId = await owner.as.mutation(api.storyboards.projects.create, {
      organizationId: team,
      name: "Launch Video",
      package: "blank",
    });
    expect((await call(t, key, "list_projects")).data).toEqual([
      expect.objectContaining({
        project_id: projectId,
        name: "Launch Video",
        has_storyboard: false,
      }),
    ]);
    const written = await call(t, key, "write_storyboard", {
      project_id: projectId,
      script: SCRIPT,
      aspect: "9:16",
      source: "From the script Launch Day",
    });
    expect(written.data).toMatchObject({ chapters: 1, takes: 2, started: true });
    expect(written.data.address).toMatch(new RegExp(`/projects/${projectId}\\?view=storyboard$`));
    const read = await call(t, key, "read_storyboard", { project_id: projectId });
    expect(read.data).toMatchObject({
      project: "Launch Video",
      has_storyboard: true,
      aspect: "9:16",
      // Written back out with each line's parts named, you included.
      script:
        "## Open\n[Full Screen · You] I have never known how to code.\n[Panel · You · Graphic] In 39 days we merged 881 changes.",
      takes: [
        { number: 1, chapter: "Open", scene: "full", line: "I have never known how to code." },
        { number: 2, chapter: "Open", scene: "panel" },
      ],
    });
    expect((await call(t, key, "list_projects")).data[0].has_storyboard).toBe(true);
  });

  test("matches a recorded take by what was said, then makes the video", async () => {
    const { t, team, owner, key } = await setUp();
    const projectId = await owner.as.mutation(api.storyboards.projects.create, {
      organizationId: team,
      name: "Launch Video",
      package: "blank",
    });
    await call(t, key, "write_storyboard", { project_id: projectId, script: SCRIPT });
    const nothing = await call(t, key, "make_storyboard_video", { project_id: projectId });
    expect(nothing).toMatchObject({
      isError: true,
      text: expect.stringMatching(/nothing to make/),
    });
    const uploadId = await recording(t, team, owner, "I have never known how to code.");
    const matched = await call(t, key, "match_storyboard_takes", {
      project_id: projectId,
      files: ["V7"],
    });
    expect(matched.data).toMatchObject({ matched: 1, picked: [], missing: [2], not_ready: [] });
    const board = await owner.as.query(api.storyboards.storyboards.get, { projectId });
    expect(board!.chapters[0]!.takes[0]!.files.you).toBe(`upload:${uploadId}#t=0,2.87`);
    const unknown = await call(t, key, "make_storyboard_video", {
      project_id: projectId,
      chapter: "Middle",
    });
    expect(unknown).toMatchObject({
      isError: true,
      text: expect.stringMatching(/no chapter called Middle/),
    });
    const made = await call(t, key, "make_storyboard_video", {
      project_id: projectId,
      chapter: "open",
    });
    // Take 2 shows a graphic beside you but has neither, so it waits for its file.
    expect(made.data).toMatchObject({ takes: 1, skipped: [2], plain: [] });
  });

  test("keeps to the team, and names a file that is not in the Library", async () => {
    const { t, team, owner, key, other, otherTeam } = await setUp();
    const projectId = await owner.as.mutation(api.storyboards.projects.create, {
      organizationId: team,
      name: "Launch Video",
      package: "blank",
    });
    const missing = await call(t, key, "storyboard_from_upload", {
      project_id: projectId,
      file: "V404",
    });
    expect(missing).toMatchObject({ isError: true, text: expect.stringMatching(/no file V404/) });
    const otherKey = await agentToken(t, other, otherTeam);
    expect((await call(t, otherKey, "list_projects")).data).toEqual([]);
    for (const [name, args] of [
      ["read_storyboard", { project_id: projectId }],
      ["write_storyboard", { project_id: projectId, script: SCRIPT }],
    ] as const) {
      expect(await call(t, otherKey, name, args)).toMatchObject({
        isError: true,
        text: expect.stringMatching(/not on this team/),
      });
    }
    expect(await call(t, key, "read_storyboard", { project_id: "nonsense" })).toMatchObject({
      isError: true,
      text: expect.stringMatching(/That project is gone/),
    });
  });
});
