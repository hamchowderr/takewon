import type { SpeedResult, ToolkitState } from "./history";
import type { Backend } from "./takewon";
import { automationName, type PlanItem, timeLimitMs } from "./plan";
import { isSettled, timeRun } from "./timings";

export interface RunOptions {
  backend: Backend;
  plan: PlanItem[];
  /** Where the dashboard runs, kept with each result. */
  dashboard: string;
  batch?: string;
  note?: string;
  /** Called with each result as soon as its run has settled, to save it at once. */
  onResult?: (result: SpeedResult) => Promise<void> | void;
  log?: (line: string) => void;
  /** How often to look at a running run. */
  pollMs?: number;
  /**
   * The toolkit counts as busy above this CPU, or while it works on any job. The test
   * waits for it to be quiet before each run, so it neither piles work on the shared
   * server nor times a run that queued behind someone else's.
   */
  busyCpuPercent?: number;
  /** How long to wait for a quiet toolkit before running anyway (and saying so). */
  quietWaitMs?: number;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}

const realSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

const isBusy = (state: ToolkitState | null, cpu: number) =>
  state !== null && (state.cpuPercent > cpu || state.jobsRunning > 0);

type Setting = Required<
  Pick<RunOptions, "log" | "pollMs" | "busyCpuPercent" | "quietWaitMs" | "now" | "sleep">
> &
  RunOptions & { batch: string; results: SpeedResult[] };

/** What every result of one item says, whatever happened to its run. */
function itemFields(setting: Setting, item: PlanItem) {
  return {
    batch: setting.batch,
    clipId: item.clip.id,
    clipName: item.clip.name,
    clipSeconds: item.clip.seconds,
    readyMadeId: item.readyMadeId,
    readyMadeName: item.readyMadeName,
    dashboard: setting.dashboard,
  };
}

async function keep(setting: Setting, result: SpeedResult) {
  setting.results.push(result);
  await setting.onResult?.(result);
}

/**
 * A run that can't start (the copy doesn't have that ready-made yet, say) is recorded as
 * failed, and the rest still run.
 */
async function couldNotStart(setting: Setting, item: PlanItem, label: string, error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  const reason = /"message":"([^"]+)"/.exec(message)?.[1] ?? message.split("\n")[0];
  await keep(setting, {
    at: new Date(setting.now()).toISOString(),
    ...itemFields(setting, item),
    status: "failed",
    seconds: null,
    firstStepAfter: null,
    steps: [],
    retries: 0,
    error: `couldn't start: ${reason}`,
    toolkit: null,
    runId: "",
    ...(setting.note ? { note: setting.note } : {}),
  });
  setting.log(`${label}: couldn't start (${reason})`);
}

/** Waits, up to a limit, for the toolkit to be quiet; says so when it never was. */
async function waitForQuiet(setting: Setting, label: string) {
  const { backend, busyCpuPercent, now } = setting;
  let toolkit = await backend.toolkit();
  const quietBy = now() + setting.quietWaitMs;
  while (isBusy(toolkit, busyCpuPercent) && now() < quietBy) {
    setting.log(
      `${label}: the toolkit is busy (CPU ${toolkit!.cpuPercent}%, ${toolkit!.jobsRunning} jobs), waiting`,
    );
    await setting.sleep(30_000);
    toolkit = await backend.toolkit();
  }
  const busyNote = isBusy(toolkit, busyCpuPercent)
    ? "The toolkit was still busy when this run started, so it is slower than it should be."
    : undefined;
  return { toolkit, busyNote };
}

/** Looks at the run until it settles, or stops it at the clip's time limit. */
async function watchRun(setting: Setting, runId: string, item: PlanItem) {
  const { backend, now } = setting;
  const giveUpAt = now() + timeLimitMs(item.clip);
  let view = await backend.run(runId);
  while (!view || !isSettled(view)) {
    if (now() > giveUpAt) {
      await backend.cancel(runId);
      return { view: await backend.run(runId), tooSlow: true };
    }
    await setting.sleep(setting.pollMs);
    view = await backend.run(runId);
  }
  return { view, tooSlow: false };
}

type Watched = Awaited<ReturnType<typeof watchRun>>;

/** The status, time and error of a run that started. */
function outcomeOf({ view, tooSlow }: Watched, startedAt: string, now: () => number) {
  const time = view ? timeRun(view) : null;
  if (tooSlow) {
    return {
      time,
      status: "too-slow" as const,
      seconds: Math.round((now() - Date.parse(startedAt)) / 1000),
      error: "stopped at the time limit",
    };
  }
  return {
    time,
    status: (time?.status === "running" ? "cancelled" : time?.status) ?? "failed",
    seconds: time?.seconds ?? null,
    // Not too slow means the run settled, so it was there to time.
    error: time?.error ?? null,
  };
}

/** Starts one item's run, waits for it and keeps its result. */
async function runItem(setting: Setting, item: PlanItem, automationId: string, label: string) {
  const { toolkit, busyNote } = await waitForQuiet(setting, label);
  const startedAt = new Date(setting.now()).toISOString();
  let runId: string;
  try {
    runId = await setting.backend.start(automationId, item.clip.url);
  } catch (error) {
    await couldNotStart(setting, item, label, error);
    return;
  }
  setting.log(`${label}: started`);
  const { time, ...outcome } = outcomeOf(
    await watchRun(setting, runId, item),
    startedAt,
    setting.now,
  );
  const note = [setting.note, busyNote].filter(Boolean).join(" ");
  const result: SpeedResult = {
    at: startedAt,
    ...itemFields(setting, item),
    ...outcome,
    firstStepAfter: time?.firstStepAfter ?? null,
    steps: time?.steps ?? [],
    retries: time?.retries ?? 0,
    toolkit,
    runId,
    ...(note ? { note } : {}),
  };
  await keep(setting, result);
  const took = result.seconds !== null ? ` in ${result.seconds} s` : "";
  setting.log(`${label}: ${result.status}${took}`);
}

/**
 * Runs every item of the plan, one after another, and times each from what the dashboard
 * recorded. Never two at once: on a shared server that would slow both down and the
 * numbers would mean nothing.
 */
export async function runSpeedTest(options: RunOptions): Promise<SpeedResult[]> {
  const now = options.now ?? Date.now;
  const setting: Setting = {
    ...options,
    log: options.log ?? (() => {}),
    pollMs: options.pollMs ?? 10_000,
    busyCpuPercent: options.busyCpuPercent ?? 50,
    quietWaitMs: options.quietWaitMs ?? 10 * 60_000,
    now,
    sleep: options.sleep ?? realSleep,
    batch: options.batch ?? new Date(now()).toISOString(),
    results: [],
  };
  const automations = new Map<string, string>();
  for (const [index, item] of options.plan.entries()) {
    const label = `${index + 1}/${options.plan.length} ${item.readyMadeName} on the ${item.clip.name}`;
    let automationId = automations.get(item.readyMadeId);
    if (!automationId) {
      try {
        automationId = await options.backend.automationFor(
          item.readyMadeId,
          automationName(item.readyMadeName),
        );
      } catch (error) {
        await couldNotStart(setting, item, label, error);
        continue;
      }
      automations.set(item.readyMadeId, automationId);
    }
    await runItem(setting, item, automationId, label);
  }
  return setting.results;
}
