import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { chatTools } from "../../src/mastra/agents/chat";
import { features } from "../../src/mastra/lib/features";
import {
  AUTO_ALLOWED_TOOLS,
  FORKED_RUN_TOOLS,
  resolveToolCategory,
} from "../../src/mastra/lib/tool-categories";
import {
  COMPUTER_ACTION_TOOLS,
  computerChooseFiles,
  computerSaveForEditor,
  computerStatus,
  finishJob,
  isLinked,
  NotLinked,
  nextJob,
  ONLINE_FOR_MS,
  resetComputerLinks,
  runOnComputer,
} from "../../src/mastra/takewon/computer-link";
import { createTakewonRoutes } from "../../src/mastra/takewon/routes";
import { callTool } from "../helpers/call-tool";
import { ctx, find } from "../helpers/route-harness";

let clock = 1_000_000;
beforeEach(() => {
  clock = 1_000_000;
  resetComputerLinks(() => clock);
});
afterEach(() => resetComputerLinks());

/** A tool call as the dashboard chat makes it: the owner is `<person>~<team>`. */
const asPerson = (person: string) => ({ agent: { resourceId: `${person}~team-1` } });

/** Plays the desktop app's page once: takes the next job and answers it. */
async function answerNext(
  person: string,
  answer: (job: { kind: string; args: unknown }) => unknown,
) {
  const job = await nextJob(person, 1_000);
  if (!job) throw new Error("no job came");
  finishJob(person, { id: job.id, ok: true, result: answer(job) });
  return job;
}

describe("the This Computer link", () => {
  it("is not connected until the desktop app asks for work", async () => {
    expect(isLinked("ana")).toBe(false);
    const waiting = nextJob("ana", 10);
    expect(isLinked("ana")).toBe(true);
    await expect(waiting).resolves.toBeNull();
    clock += ONLINE_FOR_MS + 1;
    expect(isLinked("ana")).toBe(false);
  });

  it("refuses at once when the app is not connected, instead of waiting", async () => {
    await expect(runOnComputer("ana", "status")).rejects.toBeInstanceOf(NotLinked);
  });

  it("hands a job to the page that is waiting, and the page's answer back to the tool", async () => {
    const page = nextJob("ana", 1_000);
    const asked = runOnComputer<{ watchedFolders: unknown[] }>("ana", "status");
    const job = await page;
    expect(job?.kind).toBe("status");
    expect(finishJob("ana", { id: job?.id ?? "", ok: true, result: { watchedFolders: [] } })).toBe(
      true,
    );
    await expect(asked).resolves.toEqual({ watchedFolders: [] });
  });

  it("keeps a job until the page next asks", async () => {
    await nextJob("ana", 1); // connected, nobody waiting now
    const asked = runOnComputer("ana", "open_saved", { path: "/x", show: false });
    const job = await answerNext("ana", () => ({ done: true }));
    expect(job.args).toEqual({ path: "/x", show: false });
    await expect(asked).resolves.toEqual({ done: true });
  });

  it("passes on the page's reason when it could not do the job", async () => {
    const page = nextJob("ana", 1_000);
    const asked = runOnComputer("ana", "open_saved", { path: "/etc/passwd" });
    const job = await page;
    finishJob("ana", {
      id: job?.id ?? "",
      ok: false,
      error: "Only files Takewon saved can be opened.",
    });
    await expect(asked).rejects.toThrow("Only files Takewon saved can be opened.");
  });

  it("gives up when the page never answers", async () => {
    const page = nextJob("ana", 1_000);
    const asked = runOnComputer("ana", "status", {}, 20);
    await page;
    await expect(asked).rejects.toThrow(/did not finish in time/);
  });

  it("never gives one person's jobs to another person's computer", async () => {
    const bens = nextJob("ben", 30);
    void nextJob("ana", 1_000);
    const asked = runOnComputer("ana", "status");
    await expect(bens).resolves.toBeNull();
    expect(finishJob("ben", { id: "job-anything", ok: true })).toBe(false);
    asked.catch(() => null);
  });

  it("answers an older wait with nothing when the same page asks again", async () => {
    const first = nextJob("ana", 1_000);
    const second = nextJob("ana", 1_000);
    await expect(first).resolves.toBeNull();
    const asked = runOnComputer("ana", "status");
    expect((await second)?.kind).toBe("status");
    asked.catch(() => null);
  });

  it("stops waiting when the page goes away", async () => {
    const gone = new AbortController();
    const waiting = nextJob("ana", 10_000, gone.signal);
    gone.abort();
    await expect(waiting).resolves.toBeNull();
  });
});

describe("the computer_* tools", () => {
  it("says not connected without asking the app", async () => {
    await expect(callTool(computerStatus, {}, asPerson("ana"))).resolves.toEqual({
      connected: false,
      watchedFolders: [],
    });
  });

  it("lists the folders that feed automations when connected", async () => {
    await nextJob("ana", 1); // connected, nobody waiting now
    const status = callTool(computerStatus, {}, asPerson("ana"));
    await answerNext("ana", () => ({
      watchedFolders: [{ automationName: "Weekly clips", folder: "C:\\Users\\Ana\\Videos" }],
    }));
    await expect(status).resolves.toEqual({
      connected: true,
      watchedFolders: [{ automationName: "Weekly clips", folder: "C:\\Users\\Ana\\Videos" }],
    });
  });

  it("asks the app to save a run for an editor and open it", async () => {
    await nextJob("ana", 1);
    const saved = callTool(
      computerSaveForEditor,
      { runId: "run1", open: "premiere" },
      asPerson("ana"),
    );
    const job = await answerNext("ana", () => ({
      folder: "C:\\Videos\\Takewon\\Weekly",
      files: [{ name: "Weekly.xml", path: "C:\\Videos\\Takewon\\Weekly\\Weekly.xml" }],
      failed: [],
      opened: "Weekly.xml",
    }));
    expect(job).toMatchObject({
      kind: "save_for_editor",
      args: { runId: "run1", open: "premiere" },
    });
    await expect(saved).resolves.toMatchObject({ opened: "Weekly.xml" });
  });

  it("only passes a folder for picked files when one was given", async () => {
    await nextJob("ana", 1);
    const picked = callTool(computerChooseFiles, {}, asPerson("ana"));
    const job = await answerNext("ana", () => ({ sent: [], failed: [] }));
    expect(job.args).toEqual({});
    await picked;
  });

  it("refuses a chat that came from a chat app, which has no computer", async () => {
    await expect(
      callTool(computerStatus, {}, { agent: { resourceId: "channel:slack-thread" } }),
    ).rejects.toBeInstanceOf(NotLinked);
  });

  it("are offered to the chat agent, and each action asks every time", () => {
    const tools = Object.keys(chatTools(features));
    for (const name of ["computer_status", ...COMPUTER_ACTION_TOOLS]) {
      expect(tools).toContain(name);
    }
    expect(resolveToolCategory("computer_status")).toBe("read");
    expect(AUTO_ALLOWED_TOOLS).toContain("computer_status");
    for (const name of COMPUTER_ACTION_TOOLS) {
      expect(resolveToolCategory(name)).toBeNull();
      expect(AUTO_ALLOWED_TOOLS).not.toContain(name);
      // A forked run can show no approval card, so it is never offered them.
      expect(FORKED_RUN_TOOLS).not.toContain(name);
    }
  });
});

describe("the desktop app's routes", () => {
  const next = find(createTakewonRoutes(), "/takewon/computer/next", "GET");
  const result = find(createTakewonRoutes(), "/takewon/computer/result", "POST");

  it("refuse a request nobody signed", async () => {
    const unsigned = ctx();
    await next.handler(unsigned.c);
    expect(unsigned.captured.status).toBe(401);
    const unsignedResult = ctx({ body: { id: "x", ok: true } });
    await result.handler(unsignedResult.c);
    expect(unsignedResult.captured.status).toBe(401);
  });

  it("give the signed person's page their job and take its answer", async () => {
    const page = ctx({ resourceId: "ana" });
    const waiting = next.handler(page.c);
    const asked = runOnComputer("ana", "status");
    await waiting;
    const job = (page.captured.body as { job: { id: string; kind: string } }).job;
    expect(job.kind).toBe("status");

    const answer = ctx({
      resourceId: "ana",
      body: { id: job.id, ok: true, result: { watchedFolders: [] } },
    });
    await result.handler(answer.c);
    expect(answer.captured.body).toEqual({ ok: true });
    await expect(asked).resolves.toEqual({ watchedFolders: [] });
  });

  it("refuse an answer that is not one", async () => {
    const bad = ctx({ resourceId: "ana", body: { ok: "yes" } });
    await result.handler(bad.c);
    expect(bad.captured.status).toBe(400);
  });
});
