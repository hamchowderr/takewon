import { FirecrawlBrowser } from "@mastra/browser-firecrawl";
import { z } from "zod";
import {
  walkStep,
  MAX_STEPS,
  type WalkStep,
  type Aspect,
  VIEWPORTS,
  type RefMap,
} from "./walkthrough";
import { env } from "../../lib/env";

/** Mastra's own hard cap on one recording. */
export const MAX_TAKE_MS = 120_000;
/** Stop playing steps a little before the cap, so the last one is never cut mid-way. */
export const PLAY_BUDGET_MS = 110_000;
/** One frame in every few the browser draws: about 15 a second, under Mastra's 2,000-frame buffer for two minutes. */
export const EVERY_NTH_FRAME = 4;
/** The most model steps a rehearsal may take. */
export const REHEARSAL_MAX_STEPS = 45;
/** Firecrawl session caps for a pass, in seconds. */
const SESSION_TTL = 600;
const SESSION_IDLE_TTL = 120;
export const THREAD = "page-recording";

export const takeRequest = z.object({
  organizationId: z.string().min(1).max(200),
  /** What is said over the recording: what the page should show. */
  line: z.string().min(1).max(2000),
  /** Where the recording starts. */
  url: z.string().url().max(2000),
  /** Anything else the person said about what to show. */
  notes: z.string().max(2000).default(""),
  aspect: z.enum(["16:9", "9:16", "1:1", "4:5"]).default("16:9"),
  /** The team's saved sign-in to open the pages with, a Firecrawl profile name. */
  profile: z.string().min(1).max(120).nullish(),
  /** The click path from an earlier take. Left out: the agent works one out first. */
  steps: z.array(walkStep).min(1).max(MAX_STEPS).nullish(),
  /** Where to send the video: a signed PUT link into the team's storage. */
  uploadUrl: z.string().url().max(8000),
});
export type TakeRequest = z.infer<typeof takeRequest>;

export type TakeResult = {
  steps: WalkStep[];
  /** True when the steps were worked out for this take, false when an earlier take's were played. */
  rehearsed: boolean;
  durationMs: number;
  frames: number;
  size: number;
  /** Steps left unplayed because the two minutes ran out. */
  cut: number;
};

/** A take that could not be made, with a reason a person can act on. */
export class TakeProblem extends Error {
  constructor(
    message: string,
    readonly code:
      "busy" | "no_browser" | "no_path" | "need_site" | "step_missing" | "recording" | "upload",
  ) {
    super(message);
  }
}

// --- The browser -------------------------------------------------------------------

/** What a pass needs from the browser: FirecrawlBrowser has it all; tests stand in for it. */
export type PassBrowser = Pick<
  FirecrawlBrowser,
  | "goto"
  | "snapshot"
  | "click"
  | "type"
  | "press"
  | "select"
  | "hover"
  | "back"
  | "getTools"
  | "getManagerForThread"
  | "close"
>;

export type BrowserOptions = {
  aspect: Aspect;
  profile: string | null;
  /** Set for the take: where Mastra writes the recording. */
  outputDir?: string;
};

function firecrawlBrowser({ aspect, profile, outputDir }: BrowserOptions): PassBrowser {
  if (!env.FIRECRAWL_API_KEY) {
    throw new TakeProblem(
      "Page recordings need a Firecrawl key on the agent server (FIRECRAWL_API_KEY).",
      "no_browser",
    );
  }
  const size = VIEWPORTS[aspect];
  return new FirecrawlBrowser({
    apiKey: env.FIRECRAWL_API_KEY,
    apiUrl: env.FIRECRAWL_API_URL,
    scope: "thread",
    viewport: size,
    // No JavaScript from the model, and no captions burned into the picture: the video is
    // material for an edit, where words go on in the edit.
    // (The provider's type lists only its own tools; it drops the recording ones by name too.)
    excludeTools: ["browser_evaluate", "browser_record_caption"] as unknown as ["browser_evaluate"],
    ...(outputDir
      ? {
          recording: {
            outputDir,
            maxDurationMs: MAX_TAKE_MS,
            maxWidth: size.width,
            maxHeight: size.height,
          },
        }
      : {}),
    firecrawl: {
      ttl: SESSION_TTL,
      activityTtl: SESSION_IDLE_TTL,
      ...(profile ? { profile: { name: profile, saveChanges: false } } : {}),
    },
  });
}

export let makeBrowser: (options: BrowserOptions) => PassBrowser = firecrawlBrowser;

/** For tests: hand out a stand-in browser. Pass nothing to undo. */
export function useBrowserForTests(make?: (options: BrowserOptions) => PassBrowser): void {
  makeBrowser = make ?? firecrawlBrowser;
}

export type Page = {
  setViewportSize(size: { width: number; height: number }): Promise<void>;
  evaluate(script: string): Promise<unknown>;
  context(): { addInitScript(script: string): Promise<void> };
  url(): string;
  title(): Promise<string>;
  screenshot(options: { type: "jpeg"; quality: number }): Promise<Uint8Array>;
};

export async function pageOf(browser: PassBrowser): Promise<Page> {
  const manager = (await browser.getManagerForThread(THREAD)) as unknown as {
    getPage(): Page;
  };
  return manager.getPage();
}

export async function refsOf(browser: PassBrowser): Promise<RefMap> {
  const manager = (await browser.getManagerForThread(THREAD)) as unknown as {
    getRefMap(): RefMap;
  };
  return manager.getRefMap();
}

type Box = { x: number; y: number; width: number; height: number };
type Locator = {
  scrollIntoViewIfNeeded(options?: { timeout?: number }): Promise<void>;
  boundingBox(): Promise<Box | null>;
};

export async function locatorOf(browser: PassBrowser, ref: string): Promise<Locator | null> {
  const manager = (await browser.getManagerForThread(THREAD)) as unknown as {
    getLocatorFromRef(ref: string): Promise<Locator | null>;
  };
  return manager.getLocatorFromRef(ref);
}

export const ok = (result: unknown) =>
  Boolean(result && typeof result === "object" && (result as { success?: unknown }).success);

export const errorOf = (result: unknown) =>
  String(
    (result as { message?: unknown; error?: unknown })?.message ??
      (result as { error?: unknown })?.error ??
      "the page did not answer",
  );

let paceScale = 1;
export const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms * paceScale));

/** For tests: play the beats faster (0 for no waiting). Pass nothing to undo. */
export function usePaceForTests(scale = 1): void {
  paceScale = scale;
}
