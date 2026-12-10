import { createTool } from "@mastra/core/tools";
import { z } from "zod";
import { personOf } from "./session-store";

/**
 * The This Computer link: the agent's hands on the person's own computer, through the
 * Takewon desktop app.
 *
 * The agent cannot reach a person's computer, and nothing on that computer listens for
 * it. Instead the desktop app's page asks this server, again and again, "anything for
 * me?" (GET /takewon/computer/next, through the dashboard's own proxy, signed as the
 * person). A computer_* tool puts a job in that person's queue and waits; the page takes
 * it, does it with the app's own commands (src/lib/computer-link.ts in the web app) and
 * posts the answer back (POST /takewon/computer/result).
 *
 * The page only does the few jobs it knows (JOB_KINDS), each through a command the app
 * already limits: files the person picks in the computer's own picker, folders they
 * choose, and files the app saved in its own exports folder. Every tool that does
 * something asks first (lib/tool-categories.ts). Nothing is written to disk here: a
 * restart drops waiting jobs, and the page simply asks again.
 */

/** What the desktop app's page knows how to do. */
export const JOB_KINDS = [
  "status",
  "choose_files",
  "watch_folder",
  "save_for_editor",
  "open_saved",
] as const;
export type JobKind = (typeof JOB_KINDS)[number];

export type ComputerJob = { id: string; kind: JobKind; args: Record<string, unknown> };

/** How long one "anything for me?" waits before answering "nothing" (under proxy limits). */
export const WAIT_MS = 25_000;
/** A computer that has not asked for this long is not connected. */
export const ONLINE_FOR_MS = 45_000;

/** How long a tool waits for each kind of job. A picker waits on the person. */
const TIMEOUT_MS: Record<JobKind, number> = {
  status: 20_000,
  choose_files: 10 * 60_000,
  watch_folder: 5 * 60_000,
  save_for_editor: 10 * 60_000,
  open_saved: 30_000,
};

type Pending = {
  job: ComputerJob;
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
  timer: ReturnType<typeof setTimeout>;
  taken: boolean;
};

type Line = {
  /** Jobs not yet taken, oldest first. */
  queue: Pending[];
  /** Every job the tool still waits on, taken or not. */
  waiting: Map<string, Pending>;
  /** A page waiting for work right now. */
  waiter: ((job: ComputerJob | null) => void) | null;
  lastSeen: number;
};

const lines = new Map<string, Line>();
let counter = 0;
let now: () => number = Date.now;

function lineOf(person: string): Line {
  let line = lines.get(person);
  if (!line) {
    line = { queue: [], waiting: new Map(), waiter: null, lastSeen: 0 };
    lines.set(person, line);
  }
  return line;
}

export class NotLinked extends Error {}

/** Whether the person's desktop app asked for work recently. */
export function isLinked(person: string): boolean {
  const line = lines.get(person);
  return !!line && (line.waiter !== null || now() - line.lastSeen < ONLINE_FOR_MS);
}

/**
 * The desktop app asks for its next job. Answers at once when one is waiting, else
 * waits up to `waitMs` and answers null. A newer ask from the same person replaces an
 * older one, which answers null.
 */
export function nextJob(
  person: string,
  waitMs = WAIT_MS,
  signal?: AbortSignal,
): Promise<ComputerJob | null> {
  const line = lineOf(person);
  line.lastSeen = now();
  const ready = line.queue.shift();
  if (ready) {
    ready.taken = true;
    return Promise.resolve(ready.job);
  }
  line.waiter?.(null);
  return new Promise((resolve) => {
    const done = (job: ComputerJob | null) => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", aborted);
      if (line.waiter === done) line.waiter = null;
      line.lastSeen = now();
      resolve(job);
    };
    const aborted = () => done(null);
    const timer = setTimeout(() => done(null), waitMs);
    signal?.addEventListener("abort", aborted);
    line.waiter = done;
  });
}

/** The desktop app's answer to a job: `ok` with what it found, or the reason it could not. */
export const jobResult = z.object({
  id: z.string().min(1).max(100),
  ok: z.boolean(),
  result: z.unknown().optional(),
  error: z.string().max(2000).optional(),
});

/** Hands the answer to the waiting tool. False when no tool waits on that job. */
export function finishJob(person: string, answer: z.infer<typeof jobResult>): boolean {
  const line = lines.get(person);
  const pending = line?.waiting.get(answer.id);
  if (!line || !pending) return false;
  line.lastSeen = now();
  clearTimeout(pending.timer);
  line.waiting.delete(answer.id);
  if (answer.ok) pending.resolve(answer.result ?? null);
  else pending.reject(new Error(answer.error || "The desktop app could not do that."));
  return true;
}

/**
 * Asks the person's desktop app to do a job and waits for the answer. Throws NotLinked
 * at once when the app is not connected, so the agent can say so instead of waiting.
 */
export function runOnComputer<T>(
  person: string,
  kind: JobKind,
  args: Record<string, unknown> = {},
  timeoutMs = TIMEOUT_MS[kind],
): Promise<T> {
  if (!isLinked(person)) {
    return Promise.reject(
      new NotLinked(
        "This computer is not connected. Ask the person to open the takewon desktop app and sign in; it connects by itself.",
      ),
    );
  }
  const line = lineOf(person);
  const job: ComputerJob = { id: `job-${now().toString(36)}-${++counter}`, kind, args };
  return new Promise<T>((resolve, reject) => {
    const pending: Pending = {
      job,
      resolve: resolve as (value: unknown) => void,
      reject,
      taken: false,
      timer: setTimeout(() => {
        line.waiting.delete(job.id);
        line.queue = line.queue.filter((each) => each !== pending);
        reject(
          new Error(
            pending.taken
              ? "The desktop app did not finish in time. The person may still be choosing; ask them."
              : "The desktop app did not pick this up. It may have just closed.",
          ),
        );
      }, timeoutMs),
    };
    line.waiting.set(job.id, pending);
    if (line.waiter) {
      pending.taken = true;
      line.waiter(job);
    } else {
      line.queue.push(pending);
    }
  });
}

/** For tests: forget every line, and use a clock of your own. */
export function resetComputerLinks(clock: () => number = Date.now): void {
  for (const line of lines.values()) {
    line.waiter?.(null);
    for (const pending of line.waiting.values()) clearTimeout(pending.timer);
  }
  lines.clear();
  now = clock;
}

type ToolCtx = { agent?: { resourceId?: string } } | undefined;

function personFor(ctx: ToolCtx): string {
  const resourceId = ctx?.agent?.resourceId;
  const person = resourceId ? personOf(resourceId) : null;
  if (!person) {
    throw new NotLinked(
      "Only someone using takewon itself has a computer to reach; this chat came from a chat app.",
    );
  }
  return person;
}

const watch = z.object({
  automationName: z.string(),
  folder: z.string().describe("The folder on the computer."),
});

export const computerStatus = createTool({
  id: "computer_status",
  description:
    "Whether the person's own computer is connected through the takewon desktop app, and which folders on it feed automations. Call this before any other computer_* tool when you are not sure the app is open.",
  inputSchema: z.object({}),
  outputSchema: z.object({ connected: z.boolean(), watchedFolders: z.array(watch) }),
  execute: async (_input, ctx) => {
    const person = personFor(ctx as ToolCtx);
    if (!isLinked(person)) return { connected: false, watchedFolders: [] };
    const found = await runOnComputer<{ watchedFolders: z.infer<typeof watch>[] }>(
      person,
      "status",
    );
    return { connected: true, watchedFolders: found.watchedFolders ?? [] };
  },
});

const sent = z.object({ name: z.string(), folder: z.string() });

export const computerChooseFiles = createTool({
  id: "computer_choose_files",
  description:
    "Opens the computer's own file picker on the person's screen so they can choose recordings or other files, then sends what they chose into the team's Library. Tell them the picker is open. They may choose nothing.",
  inputSchema: z.object({
    folder: z
      .string()
      .max(200)
      .optional()
      .describe(
        'A folder inside Uploads to put them in, such as "Interviews". Leave out for Uploads itself.',
      ),
  }),
  outputSchema: z.object({ sent: z.array(sent), failed: z.array(z.string()) }),
  execute: async ({ folder }, ctx) =>
    runOnComputer(personFor(ctx as ToolCtx), "choose_files", folder ? { folder } : {}),
});

export const computerWatchFolder = createTool({
  id: "computer_watch_folder",
  description:
    "Opens the computer's own folder picker so the person can choose a folder whose new files go to an automation's folder trigger, starting a run each time something lands there. Only for an automation that starts from a folder (its trigger is a folder). Runs only while the desktop app is open.",
  inputSchema: z.object({ automationId: z.string().min(1).max(200) }),
  outputSchema: z.object({ watching: z.boolean(), folder: z.string().nullable() }),
  execute: async ({ automationId }, ctx) =>
    runOnComputer(personFor(ctx as ToolCtx), "watch_folder", { automationId }),
});

const savedFile = z.object({ name: z.string(), path: z.string() });

export const computerSaveForEditor = createTool({
  id: "computer_save_for_editor",
  description:
    "Saves a finished run's timelines (Premiere Pro and DaVinci Resolve .xml, Final Cut Pro .fcpxml), captions, the original recording and the finished clips into one folder on the person's computer. With `open`, the timeline for that editor then opens in it. Only runs that cut a recording have timelines.",
  inputSchema: z.object({
    runId: z.string().min(1).max(200),
    open: z
      .enum(["premiere", "resolve", "finalcut"])
      .optional()
      .describe("Open the timeline in this editor once saved."),
  }),
  outputSchema: z.object({
    folder: z.string(),
    files: z.array(savedFile),
    failed: z.array(z.string()),
    opened: z.string().nullable(),
  }),
  execute: async ({ runId, open }, ctx) =>
    runOnComputer(personFor(ctx as ToolCtx), "save_for_editor", open ? { runId, open } : { runId }),
});

export const computerOpenSaved = createTool({
  id: "computer_open_saved",
  description:
    "Opens a file that computer_save_for_editor saved, in the app the computer opens it with, or shows it in its folder. Only files takewon saved can be opened.",
  inputSchema: z.object({
    path: z.string().min(1).max(2000).describe("A path computer_save_for_editor returned."),
    show: z.boolean().optional().describe("Show it in its folder instead of opening it."),
  }),
  outputSchema: z.object({ done: z.boolean() }),
  execute: async ({ path, show }, ctx) =>
    runOnComputer(personFor(ctx as ToolCtx), "open_saved", { path, show: show === true }),
});

export const computerTools = {
  computer_status: computerStatus,
  computer_choose_files: computerChooseFiles,
  computer_watch_folder: computerWatchFolder,
  computer_save_for_editor: computerSaveForEditor,
  computer_open_saved: computerOpenSaved,
};

/** Look-only: says whether the app is connected and which folders feed automations. */
export const COMPUTER_READ_TOOLS = ["computer_status"] as const;
/** Each acts on the person's computer, so each asks every time. */
export const COMPUTER_ACTION_TOOLS = [
  "computer_choose_files",
  "computer_watch_folder",
  "computer_save_for_editor",
  "computer_open_saved",
] as const;

export const COMPUTER_INSTRUCTIONS = `
On this computer: when the person uses the takewon desktop app, you can work on their own computer through the computer_* tools. Check with computer_status first. If it says not connected, tell them to open the desktop app; never pretend to reach their computer.
- To bring recordings in from their computer, use computer_choose_files: it opens their own file picker, and they choose. You never browse their disk.
- To have a folder on their computer start an automation, use computer_watch_folder on an automation that starts from a folder.
- To hand a finished run to Premiere Pro, DaVinci Resolve or Final Cut Pro, use computer_save_for_editor (with open to open it straight away), then computer_open_saved to open or show a saved file. CapCut opens no timeline: point them at the saved clips instead.
Each of these asks the person first.`.trim();
