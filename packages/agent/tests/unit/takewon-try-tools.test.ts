import { getFunctionName } from "convex/server";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { type DashClient, useDashClientForTests } from "../../src/mastra/takewon/convex";
import { forgetSessions, rememberSession } from "../../src/mastra/takewon/session-store";
import { listRuns } from "../../src/mastra/takewon/run-tools";
import { checkRun } from "../../src/mastra/takewon/run-tools";
import { runReport } from "../../src/mastra/takewon/run-tools";
import { tryAutomation } from "../../src/mastra/takewon/run-tools";
import { listUploads } from "../../src/mastra/takewon/run-tools";
import { TAKEWON_INSTRUCTIONS } from "../../src/mastra/takewon/tools";

/**
 * The tools the agent uses to try an automation before it offers to switch it on. Convex
 * is stood in for by a client that writes down what it was asked.
 */
const USER = "u-try";
type Call = { kind: string; name: string; args: Record<string, unknown> };
let calls: Call[] = [];
let answers: Record<string, (args: Record<string, unknown>) => unknown> = {};

const fake = (kind: string) => async (ref: never, args: Record<string, unknown>) => {
  const name = getFunctionName(ref);
  calls.push({ kind, name, args });
  const answer = answers[name];
  if (!answer) throw new Error(`No answer for ${name}`);
  return answer(args);
};
const client = { query: fake("query"), mutation: fake("mutation"), action: fake("action") };
const ctx = { agent: { resourceId: USER } } as never;
const run = (tool: { execute?: (input: never, ctx: never) => unknown }, input: unknown) =>
  tool.execute?.(input as never, ctx);

const nodes = [
  { id: "clips", kind: "clips", label: "Cut into short clips" },
  { id: "caption", kind: "step", stepId: "video-caption" },
];
type Step = {
  nodeId: string;
  status: string;
  error: string | null;
  outputs: string[];
  retries: number;
  approval?: { asked: string[]; decidedBy: string | null; decidedAutomatically: boolean } | null;
};
const runView = (status: string, steps: Step[]) => ({
  _id: "run_1",
  automationId: "auto_1",
  status,
  error: null,
  nodes,
  steps,
});

beforeEach(() => {
  calls = [];
  answers = {};
  useDashClientForTests(() => client as unknown as DashClient);
  rememberSession(USER, { convexToken: "t", organizationId: "team_1", automationId: "auto_1" });
});
afterEach(() => {
  useDashClientForTests();
  forgetSessions();
});

describe("list_uploads", () => {
  it("lists the files a run can start from, newest first, without brand files", async () => {
    answers["library/storage:listUploads"] = () => [
      {
        _id: "up_2",
        fileName: "talk.mp4",
        contentType: "video/mp4",
        status: "ready",
        purpose: null,
        details: { duration: 62.5 },
      },
      {
        _id: "up_logo",
        fileName: "logo.png",
        contentType: "image/png",
        status: "ready",
        purpose: "brand",
        details: null,
      },
      {
        _id: "up_3",
        fileName: "half.mp4",
        contentType: "video/mp4",
        status: "uploading",
        purpose: null,
        details: null,
      },
      {
        _id: "up_1",
        fileName: "song.mp3",
        contentType: "audio/mpeg",
        status: "ready",
        purpose: null,
        details: null,
      },
    ];
    expect(await run(listUploads, {})).toEqual({
      uploads: [
        { id: "up_2", name: "talk.mp4", kind: "video", seconds: 62.5 },
        { id: "up_1", name: "song.mp3", kind: "audio", seconds: null },
      ],
    });
    expect(calls[0]?.args).toEqual({ organizationId: "team_1" });
  });

  it("is what the agent offers as choices when it asks which file to use", () => {
    // Asking "which file?" must show the team's own files, not a blank text box.
    const rule = TAKEWON_INSTRUCTIONS.split("\n").find((line) =>
      line.includes("which of the team's files to use"),
    );
    expect(rule).toContain("call list_uploads first and ask with ask_user");
    expect(rule).toContain("selectionMode multi_select");
    // The try no longer quietly takes the newest file when there is a choice to make.
    expect(TAKEWON_INSTRUCTIONS).not.toContain("the newest it would take");
    expect(TAKEWON_INSTRUCTIONS).toContain("the team has more than one upload, ask which");
  });
});

describe("try_automation", () => {
  it("tries the open automation and gives the address of the run", async () => {
    answers["automations/automations:tryOnUpload"] = () => ({
      runId: "run_1",
      fileName: "talk.mp4",
    });
    expect(await run(tryAutomation, {})).toEqual({
      runId: "run_1",
      fileName: "talk.mp4",
      address: "/automations/auto_1/runs/run_1",
    });
    expect(calls).toEqual([
      {
        kind: "action",
        name: "automations/automations:tryOnUpload",
        args: { automationId: "auto_1" },
      },
    ]);
  });

  it("passes on the upload asked for", async () => {
    answers["automations/automations:tryOnUpload"] = () => ({
      runId: "run_2",
      fileName: "song.mp3",
    });
    await run(tryAutomation, { automationId: "auto_9", uploadId: "up_1" });
    expect(calls[0]?.args).toEqual({ automationId: "auto_9", uploadId: "up_1" });
  });

  it("gives the dashboard's own reason when it cannot", async () => {
    answers["automations/automations:tryOnUpload"] = () => {
      throw Object.assign(new Error("x"), {
        data: {
          message: "There are no uploads to try it on. Add a file to the Library first.",
        },
      });
    };
    await expect(run(tryAutomation, {})).rejects.toThrow(/Add a file to the Library/);
  });
});

describe("check_run", () => {
  it("reads each step in canvas order, with what it made", () => {
    const report = runReport(
      runView("done", [
        {
          nodeId: "caption",
          status: "done",
          error: null,
          outputs: ["https://s3.test/b/out/clip-1-captioned.mp4?X-Amz-Signature=abc"],
          retries: 0,
        },
        {
          nodeId: "clips",
          status: "done",
          error: null,
          outputs: ["https://s3.test/b/out/clip-1.mp4", "https://s3.test/b/out/clip-2.mp4"],
          retries: 1,
        },
      ]),
    );
    expect(report.finished).toBe(true);
    expect(report.address).toBe("/automations/auto_1/runs/run_1");
    expect(report.steps).toEqual([
      {
        id: "clips",
        type: "clips",
        name: "Cut into short clips",
        status: "done",
        error: null,
        made: ["clip-1.mp4", "clip-2.mp4"],
        madeCount: 2,
        triedAgain: 1,
      },
      {
        id: "caption",
        type: "step:video-caption",
        name: null,
        status: "done",
        error: null,
        made: ["clip-1-captioned.mp4"],
        madeCount: 1,
        triedAgain: 0,
      },
    ]);
  });

  it("says who approved an approval step, so it never reads as passed straight through", () => {
    const step = (approval: Step["approval"], status = "done"): Step => ({
      nodeId: "clips",
      status,
      error: null,
      outputs: [],
      retries: 0,
      approval,
    });
    const approvalOf = (one: Step) => runReport(runView("done", [one])).steps[0]?.approval;
    expect(
      approvalOf(step({ asked: [], decidedBy: "Store Review", decidedAutomatically: false })),
    ).toEqual({ decided: "approved", by: "Store Review" });
    expect(
      approvalOf(step({ asked: [], decidedBy: null, decidedAutomatically: true }, "failed")),
    ).toEqual({
      decided: "sent back",
      by: "nobody, so it decided by itself when the time was up",
    });
    expect(
      approvalOf(
        step({ asked: ["Sam"], decidedBy: null, decidedAutomatically: false }, "waiting_approval"),
      ),
    ).toEqual({ decided: "not yet", waitingFor: ["Sam"] });
    // Steps that never wait on a person carry no approval at all.
    expect(runReport(runView("done", [step(null)])).steps[0]).not.toHaveProperty("approval");
  });

  it("waits while the run is going, and answers once it stops", async () => {
    let asked = 0;
    answers["automations/runs:get"] = () =>
      ++asked < 2
        ? runView("running", [
            { nodeId: "clips", status: "running", error: null, outputs: [], retries: 0 },
          ])
        : runView("failed", [
            {
              nodeId: "clips",
              status: "failed",
              error: "The toolkit could not read the file.",
              outputs: [],
              retries: 2,
            },
          ]);
    const report = (await run(checkRun, { runId: "run_1", waitSeconds: 10 })) as ReturnType<
      typeof runReport
    >;
    expect(asked).toBe(2);
    expect(report.status).toBe("failed");
    expect(report.steps[0]?.error).toBe("The toolkit could not read the file.");
    expect(report.steps[1]?.status).toBe("pending");
  }, 15_000);

  it("does not wait on a run that is waiting for a person", async () => {
    answers["automations/runs:get"] = () => runView("waiting", []);
    const report = (await run(checkRun, { runId: "run_1", waitSeconds: 60 })) as ReturnType<
      typeof runReport
    >;
    expect(report.status).toBe("waiting");
    expect(report.finished).toBe(false);
    expect(calls).toHaveLength(1);
  });

  it("says so when there is no such run", async () => {
    answers["automations/runs:get"] = () => null;
    await expect(run(checkRun, { runId: "nope", waitSeconds: 0 })).rejects.toThrow(/no such run/);
  });
});

describe("list_runs", () => {
  const rows = [
    {
      _id: "run_3",
      automationId: "auto_2",
      automationName: "Podcast Clips",
      status: "running",
      startedAt: Date.UTC(2026, 11, 8, 9, 0),
      finishedAt: null,
      error: null,
      startedWith: "episode-12.mp4",
    },
    {
      _id: "run_2",
      automationId: "auto_1",
      automationName: "Approval test",
      status: "done",
      startedAt: Date.UTC(2026, 11, 7, 20, 0),
      finishedAt: Date.UTC(2026, 11, 7, 20, 5),
      error: null,
      startedWith: "talk.mp4",
    },
  ];

  it("lists the team's runs newest first, with the address of each", async () => {
    answers["automations/runs:listForTeam"] = () => ({ runs: rows, failedCount: 0 });
    const out = (await run(listRuns, { status: "all", limit: 10 })) as {
      runs: {
        runId: string;
        startedWith: string | null;
        address: string;
        finishedAt: string | null;
      }[];
    };
    expect(out.runs.map((one) => one.runId)).toEqual(["run_3", "run_2"]);
    expect(out.runs[1]).toMatchObject({
      startedWith: "talk.mp4",
      address: "/automations/auto_1/runs/run_2",
      finishedAt: "2026-12-07T20:05:00.000Z",
    });
    expect(calls[0].args).toEqual({ organizationId: "team_1", status: "all" });
  });

  it("finds one automation's runs by its name, whatever the case", async () => {
    answers["automations/runs:listForTeam"] = () => ({ runs: rows, failedCount: 0 });
    const out = (await run(listRuns, {
      automation: "approval TEST",
      status: "all",
      limit: 10,
    })) as {
      runs: { runId: string }[];
    };
    expect(out.runs.map((one) => one.runId)).toEqual(["run_2"]);
  });
});
