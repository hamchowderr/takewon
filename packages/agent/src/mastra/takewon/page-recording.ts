import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  describeStep,
  PACE,
  PAGE_HELPERS,
  refOfTarget,
  type Target,
  VIEWPORTS,
  type WalkStep,
} from "./walkthrough";
import {
  errorOf,
  EVERY_NTH_FRAME,
  locatorOf,
  makeBrowser,
  MAX_TAKE_MS,
  ok,
  type Page,
  pageOf,
  type PassBrowser,
  PLAY_BUDGET_MS,
  refsOf,
  TakeProblem,
  type TakeRequest,
  type TakeResult,
  THREAD,
  wait,
} from "./page-recording-browser";
import { rehearse } from "./page-recording-rehearse";

/**
 * # Recording a storyboard line as a video of a web page
 *
 * Two passes, each in its own Firecrawl browser session (the hosted browser the agent
 * already uses, see lib/firecrawl-browser.ts):
 *
 * 1. **Rehearsal.** A model reads the line, opens the page and clicks through it until it
 *    shows what the line says. Nothing is recorded. Every action that worked is kept as a
 *    step of the take's click path (./walkthrough.ts).
 * 2. **Take.** The steps are played back with Mastra's browser recording on (the alpha
 *    `browser_record` tool of `@mastra/core`, turned on by the provider's `recording`
 *    option). A pointer glides to each thing before it is clicked. The video is a
 *    Motion-JPEG `.avi` without sound, which the dashboard has the toolkit turn into MP4.
 *
 * Recording the rehearsal itself would keep every pause while the model thinks. Playing
 * the steps back gives an even video, and the same steps can be played again later to
 * record the take again after the page changes, with no model and no AI spend.
 *
 * Mastra keeps one recording at a time per server process, and Firecrawl bills each open
 * session by the minute, so one take is made at a time here (`busy`), and the dashboard
 * queues them one at a time too. Sessions are always closed when a pass ends.
 *
 * Signed-in pages: a team's saved sign-in is a Firecrawl profile (./sign-ins.ts). Both
 * passes open it read-only (`saveChanges: false`), so a recording never changes it and
 * never waits on another session saving it.
 */

// --- One at a time -------------------------------------------------------------------

let busy = false;

// --- The take ------------------------------------------------------------------------

type Pointer = { x: number; y: number };

async function helper(page: Page, call: string): Promise<void> {
  await page.evaluate(`window.__takewon && window.__takewon.${call}`).catch(() => undefined);
}

/** The ref of a step's element on the page as it is now, looking again while it loads. */
async function findRef(browser: PassBrowser, step: WalkStep & { target: Target }) {
  for (let attempt = 0; attempt < 4; attempt += 1) {
    if (attempt > 0) await wait(800);
    await browser.snapshot({}, THREAD);
    const ref = refOfTarget(await refsOf(browser), step.target);
    if (ref) return ref;
  }
  throw new TakeProblem(
    `The page no longer has what this step clicks: "${describeStep(step)}". Record the take with a new path.`,
    "step_missing",
  );
}

/** Moves the pointer to an element's middle, scrolling it into view first. */
async function pointAt(browser: PassBrowser, page: Page, ref: string, from: Pointer) {
  const locator = await locatorOf(browser, ref);
  if (!locator) return from;
  await locator.scrollIntoViewIfNeeded({ timeout: 3000 }).catch(() => undefined);
  const box = await locator.boundingBox().catch(() => null);
  if (!box) return from;
  const to = { x: Math.round(box.x + box.width / 2), y: Math.round(box.y + box.height / 2) };
  await helper(page, `place(${from.x}, ${from.y})`);
  await helper(page, `glide(${to.x}, ${to.y}, ${PACE.glide})`);
  await wait(PACE.glide + PACE.beforeAct);
  return to;
}

/** Plays one step, with the pointer and the beats a viewer needs to follow it. */
async function play(
  browser: PassBrowser,
  page: Page,
  step: WalkStep,
  pointer: Pointer,
): Promise<Pointer> {
  let at = pointer;
  let result: unknown = { success: true };
  switch (step.do) {
    case "goto":
      result = await browser.goto({ url: step.url, waitUntil: "load", timeout: 30_000 }, THREAD);
      await wait(PACE.afterLoad);
      break;
    case "click":
    case "hover":
    case "type":
    case "select": {
      const ref = await findRef(browser, step);
      at = await pointAt(browser, page, ref, pointer);
      if (step.do === "click") {
        await helper(page, "pulse()");
        result = await browser.click({ ref, waitUntil: "load", timeout: 15_000 }, THREAD);
      } else if (step.do === "hover") {
        result = await browser.hover({ ref }, THREAD);
      } else if (step.do === "type") {
        await helper(page, "pulse()");
        result = await browser.type(
          { ref, text: step.text, clear: step.clear, delay: PACE.typeDelay },
          THREAD,
        );
      } else {
        result = await browser.select({ ref, label: step.label }, THREAD);
      }
      break;
    }
    case "press":
      result = await browser.press({ key: step.key }, THREAD);
      break;
    case "scroll": {
      const top = step.direction === "down" ? step.amount : -step.amount;
      await page
        .evaluate(`window.scrollBy({ top: ${top}, behavior: "smooth" })`)
        .catch(() => undefined);
      break;
    }
    case "back":
      result = await browser.back(THREAD);
      await wait(PACE.afterLoad - PACE.afterStep);
      break;
    case "pause":
      await wait(step.ms);
      break;
  }
  if (!ok(result)) {
    throw new TakeProblem(
      `"${describeStep(step)}" did not work: ${errorOf(result)}.`,
      "step_missing",
    );
  }
  // A new page draws its own pointer; put it back where it was.
  await helper(page, `place(${at.x}, ${at.y})`);
  await wait(PACE.afterStep);
  return at;
}

type RecordTool = {
  execute(input: unknown, context: unknown): Promise<Record<string, unknown>>;
};

/** Plays a click path with recording on, and returns the `.avi` Mastra wrote. */
export async function recordPath(
  request: Pick<TakeRequest, "aspect" | "profile">,
  steps: WalkStep[],
  outputDir: string,
): Promise<{ filePath: string; durationMs: number; frames: number; cut: number }> {
  const browser = makeBrowser({
    aspect: request.aspect,
    profile: request.profile ?? null,
    outputDir,
  });
  const recorder = (browser.getTools() as Record<string, RecordTool | undefined>).browser_record;
  if (!recorder) throw new TakeProblem("This browser cannot record.", "recording");
  const context = { agent: { threadId: THREAD } };
  let recording = false;
  try {
    const [first, ...rest] = steps;
    if (first?.do !== "goto")
      throw new TakeProblem("A click path starts by opening a page.", "no_path");
    // Open the first page before recording, so the video starts on it, not on a blank tab.
    const opened = await browser.goto({ url: "about:blank" }, THREAD);
    if (!ok(opened))
      throw new TakeProblem(`The browser did not open: ${errorOf(opened)}.`, "no_browser");
    const page = await pageOf(browser);
    await page.context().addInitScript(PAGE_HELPERS);
    await page.setViewportSize(VIEWPORTS[request.aspect]);
    const loaded = await browser.goto(
      { url: first.url, waitUntil: "load", timeout: 30_000 },
      THREAD,
    );
    if (!ok(loaded))
      throw new TakeProblem(`${first.url} did not open: ${errorOf(loaded)}.`, "step_missing");
    await wait(PACE.afterLoad);

    const size = VIEWPORTS[request.aspect];
    const started = await recorder.execute(
      {
        action: "start",
        maxDurationMs: MAX_TAKE_MS,
        everyNthFrame: EVERY_NTH_FRAME,
        maxWidth: size.width,
        maxHeight: size.height,
      },
      context,
    );
    if (started.isError) throw new TakeProblem(String(started.content), "recording");
    recording = true;
    const begun = Date.now();
    let pointer: Pointer = { x: Math.round(size.width / 2), y: Math.round(size.height / 2) };
    await helper(page, `place(${pointer.x}, ${pointer.y})`);
    await wait(PACE.afterStep);
    let played = 0;
    for (const step of rest) {
      if (Date.now() - begun > PLAY_BUDGET_MS) break;
      pointer = await play(browser, page, step, pointer);
      played += 1;
    }
    await wait(PACE.end);
    const stopped = await recorder.execute({ action: "stop" }, context);
    recording = false;
    if (stopped.isError || typeof stopped.filePath !== "string") {
      throw new TakeProblem(String(stopped.content ?? "The recording did not save."), "recording");
    }
    return {
      filePath: stopped.filePath,
      durationMs: Number(stopped.durationMs) || 0,
      frames: Number(stopped.frameCount) || 0,
      cut: rest.length - played,
    };
  } finally {
    // A take that failed part-way still ends its recording, so the next one can start.
    if (recording) await recorder.execute({ action: "stop" }, context).catch(() => undefined);
    await browser.close().catch(() => undefined);
  }
}

/** Sends the finished file to the team's storage. */
async function send(filePath: string, uploadUrl: string): Promise<number> {
  const bytes = await readFile(filePath);
  const response = await fetch(uploadUrl, {
    method: "PUT",
    headers: { "content-type": "video/x-msvideo" },
    body: bytes,
    signal: AbortSignal.timeout(180_000),
  });
  if (!response.ok) {
    throw new TakeProblem(
      `The team's storage would not take the recording (${response.status}).`,
      "upload",
    );
  }
  return (await stat(filePath)).size;
}

/**
 * Makes one take: works out the click path when there is none, records it, and sends the
 * video to the team's storage. One at a time per server.
 */
export async function makeTake(
  request: TakeRequest,
  teamKey: string | null,
  person: string | null = null,
): Promise<TakeResult> {
  if (busy) {
    throw new TakeProblem(
      "Another page recording is being made. It will be this one's turn next.",
      "busy",
    );
  }
  busy = true;
  const dir = await mkdtemp(join(tmpdir(), "takewon-recording-"));
  try {
    const rehearsed = !request.steps;
    const steps = request.steps ?? (await rehearse(request, teamKey, person));
    const take = await recordPath(request, steps, dir);
    const size = await send(take.filePath, request.uploadUrl);
    return {
      steps,
      rehearsed,
      durationMs: take.durationMs,
      frames: take.frames,
      size,
      cut: take.cut,
    };
  } finally {
    busy = false;
    await rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
}
