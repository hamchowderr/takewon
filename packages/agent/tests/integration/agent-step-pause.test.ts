import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Mastra } from "@mastra/core/mastra";
import { LibSQLStore } from "@mastra/libsql";
import { afterAll, describe, expect, it } from "vitest";
import { agentStepAgent, agentStepRequest } from "../../src/mastra/takewon/agent-step";
import { createTakewonRoutes } from "../../src/mastra/takewon/routes";
import { ctx, find } from "../helpers/route-harness";

/**
 * An Agent step that calls one of the dashboard's tools pauses, and picks up when the
 * dashboard sends the result back, even after the agent server restarts. The model is the
 * stand-in (AIMock); its answers are at the top of fixtures/chat.json.
 */

const routes = createTakewonRoutes();
const run = find(routes, "/takewon/agent-step", "POST");
const resume = find(routes, "/takewon/agent-step/resume", "POST");

const folder = mkdtempSync(join(tmpdir(), "agent-step-pause-"));
const url = `file:${join(folder, "runs.db")}`;
afterAll(() => rmSync(folder, { recursive: true, force: true }));

/** The agent server, started on the same storage file each time. */
function startServer(id: string) {
  new Mastra({ agents: { agentStep: agentStepAgent }, storage: new LibSQLStore({ id, url }) });
}

function request(overrides: Record<string, unknown> = {}) {
  return {
    team: "Ruiz Studio",
    automation: "Short From A Talk",
    step: "Trim the best part",
    prompt: "AGENT STEP TEST: trim the best clip",
    answer: "text",
    maxRounds: 10,
    tools: [
      {
        name: "trim_video",
        description: "Trims a video to its best part.",
        inputs: [
          { name: "file", description: "The file's exact name", type: "text" },
          { name: "seconds", description: "How long the result is", type: "number" },
        ],
      },
    ],
    context: {
      now: "Wednesday 2 December 2026, 1:20 PM",
      timeZone: "America/Los_Angeles",
      forWhom: "Ruiz Studio (the team's own brand)",
      files: [{ name: "Keynote Q&A.mp4", url: "https://files.example/keynote.mp4" }],
    },
    ...overrides,
  };
}

type Paused = { paused: { runId: string; toolCallId: string; tool: string; input: unknown } };

describe("an Agent step that waits on the dashboard", () => {
  let paused: Paused["paused"];

  it("pauses when the agent calls a dashboard tool, saying what it asked for", async () => {
    startServer("first-start");
    const { c, captured } = ctx({ resourceId: "u1", body: request() });
    await run.handler(c);
    expect(captured.status).toBe(200);
    const body = captured.body as Paused & { answer?: unknown; usage: object };
    expect(body.answer).toBeUndefined();
    expect(body.paused).toMatchObject({
      toolCallId: "toolu_agent_step_trim",
      tool: "trim_video",
      input: { file: "Keynote Q&A.mp4", seconds: 30 },
    });
    expect(body.paused.runId).toBeTruthy();
    expect(body.usage).toHaveProperty("inputTokens");
    paused = body.paused;
  });

  it("picks up after a restart with the result, and answers", async () => {
    // A new server on the same storage: the paused run is read back from it.
    startServer("after-restart");
    const body = {
      ...request(),
      resume: {
        runId: paused.runId,
        toolCallId: paused.toolCallId,
        result: { urls: ["https://files.example/trim.mp4"] },
      },
    };
    const { c, captured } = ctx({ resourceId: "u1", body });
    await resume.handler(c);
    expect(captured.status).toBe(200);
    expect((captured.body as { answer: unknown }).answer).toEqual({
      text: "Trimmed the keynote to its best 30 seconds.",
    });
  });

  it("fails cleanly for a run it does not have", async () => {
    const body = {
      ...request(),
      resume: { runId: "no-such-run", toolCallId: "toolu_agent_step_trim", result: {} },
    };
    const { c, captured } = ctx({ resourceId: "u1", body });
    await resume.handler(c);
    expect(captured.status).toBe(502);
    expect(captured.body).toHaveProperty("error");
  });

  it("refuses an unsigned resume, one with no run, and a tool named like ours", async () => {
    const unsigned = ctx({ body: { ...request(), resume: { runId: "r", toolCallId: "t" } } });
    await resume.handler(unsigned.c);
    expect(unsigned.captured.status).toBe(401);
    const noRun = ctx({ resourceId: "u1", body: request() });
    await resume.handler(noRun.c);
    expect(noRun.captured.status).toBe(400);
    const taken = agentStepRequest.safeParse(
      request({ tools: [{ name: "read_skill", description: "Mine." }] }),
    );
    expect(taken.success).toBe(false);
  });
});
