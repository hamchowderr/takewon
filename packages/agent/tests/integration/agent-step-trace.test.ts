import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Mastra } from "@mastra/core/mastra";
import { LibSQLStore } from "@mastra/libsql";
import { Observability } from "@mastra/observability";
import { afterAll, describe, expect, it } from "vitest";
import {
  agentStepAgent,
  agentStepRequest,
  agentStepTracing,
} from "../../src/mastra/takewon/agent-step";
import { createTakewonRoutes } from "../../src/mastra/takewon/routes";
import { ctx, find } from "../helpers/route-harness";

/**
 * An Agent step's trace is named after the automation and step, carries the dashboard's
 * run and step, and stays one trace when the step pauses and picks up. The model is the
 * stand-in (AIMock); its answers are at the top of fixtures/chat.json.
 */

const routes = createTakewonRoutes();
const run = find(routes, "/takewon/agent-step", "POST");
const resume = find(routes, "/takewon/agent-step/resume", "POST");

const folder = mkdtempSync(join(tmpdir(), "agent-step-trace-"));
afterAll(() => rmSync(folder, { recursive: true, force: true }));

type Span = {
  traceId: string;
  name: string;
  isRootSpan?: boolean;
  metadata?: Record<string, unknown>;
};
const spans: Span[] = [];
new Mastra({
  agents: { agentStep: agentStepAgent },
  storage: new LibSQLStore({ id: "trace", url: `file:${join(folder, "runs.db")}` }),
  observability: new Observability({
    configs: {
      default: {
        serviceName: "test",
        exporters: [
          {
            name: "capture",
            exportTracingEvent: async (event: { type: string; exportedSpan: Span }) => {
              if (event.type === "span_ended") spans.push(event.exportedSpan);
            },
            flush: async () => {},
            shutdown: async () => {},
          } as never,
        ],
      },
    },
  }),
});

const request = {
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
  trace: { run: "run_1", step: "step_1" },
};

describe("an Agent step's trace", () => {
  it("names the trace and ties it to the dashboard's run, across a pause", async () => {
    const first = ctx({ resourceId: "u1", body: request });
    await run.handler(first.c);
    expect(first.captured.status).toBe(200);
    const paused = first.captured.body as {
      traceId: string;
      paused: { runId: string; toolCallId: string };
    };
    expect(paused.traceId).toMatch(/^[0-9a-f]{32}$/);

    const second = ctx({
      resourceId: "u1",
      body: {
        ...request,
        trace: { ...request.trace, traceId: paused.traceId },
        resume: {
          runId: paused.paused.runId,
          toolCallId: paused.paused.toolCallId,
          result: { urls: ["https://files.example/trim.mp4"] },
        },
      },
    });
    await resume.handler(second.c);
    expect(second.captured.status).toBe(200);
    expect((second.captured.body as { traceId: string }).traceId).toBe(paused.traceId);

    const roots = spans.filter((span) => span.isRootSpan);
    expect(roots.length).toBeGreaterThanOrEqual(2);
    for (const root of roots) {
      expect(root.traceId).toBe(paused.traceId);
      expect(root.name).toBe("agent step: Short From A Talk / Trim the best part");
      expect(root.metadata).toMatchObject({ takewonRun: "run_1", takewonStep: "step_1" });
    }
  });

  it("takes only a trace id the tracing can use", () => {
    const bad = agentStepRequest.safeParse({
      ...request,
      trace: { ...request.trace, traceId: "x;y" },
    });
    expect(bad.success).toBe(false);
    const parsed = agentStepRequest.parse(request);
    expect(agentStepTracing(parsed)).toEqual({
      rootSpanName: "agent step: Short From A Talk / Trim the best part",
      metadata: {
        automation: "Short From A Talk",
        step: "Trim the best part",
        takewonRun: "run_1",
        takewonStep: "step_1",
      },
    });
  });
});
