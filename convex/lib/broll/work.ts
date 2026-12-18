import { type AutomationNode, type BrollMoment, type StockHit } from "@takewon/automation-core";
import { internal } from "../../_generated/api";
import type { Doc, Id } from "../../_generated/dataModel";
import { type ActionCtx, type QueryCtx } from "../../_generated/server";
import { bucketForFile, presign } from "../bucket";
import { stepAt } from "../runSteps";

// Signed links the toolkit reads files through: long enough to wait in the queue.
export const READ_LINK_SECONDS = 7 * 24 * 60 * 60;
// Moments of one video looked at, at most; a long talk is sampled evenly.
export const MAX_MOMENTS_PER_VIDEO = 80;
// Moments of one video searched on stock, at most.
export const MAX_STOCK_SEARCHES = 12;
// Stills sent to the picture model in one job (the toolkit takes 60).
export const MAX_STILLS = 40;
/** Stock videos kept per moment, so 12 searched moments give at most 36 stills. */
export const STOCK_PER_MOMENT = 3;
/**
 * At most this many phrases go to the picture model in one run. Its answer (one vector of
 * 512 numbers per phrase and per still) is kept on the job, which must stay well under a
 * document's size limit: 120 vectors is about half a megabyte.
 */
export const MAX_LOOK_TEXTS = 80;
// Library frames each moment's search looks at.
export const FRAMES_PER_SEARCH = 24;
export const MAX_LOOK_AT_ONCE = 200;
export async function readLink(ctx: ActionCtx, item: Doc<"libraryItems">): Promise<string | null> {
  if (!item.key) return item.url ?? null;
  const connection = await ctx.runQuery(internal.library.storage.load, {
    organizationId: item.organizationId,
  });
  if (!connection) return null;
  try {
    return await presign(await bucketForFile(connection, item), "GET", item.key, READ_LINK_SECONDS);
  } catch {
    return null;
  }
}

interface LookedFrame {
  time: number;
  face: number;
  vector: number[];
}

export function framesOf(result: unknown): { duration: number; frames: LookedFrame[] } | null {
  const media = (result as { media?: unknown } | null)?.media as
    { duration?: unknown; frames?: unknown } | undefined;
  if (!media || !Array.isArray(media.frames)) return null;
  const frames: LookedFrame[] = [];
  for (const raw of media.frames) {
    const frame = raw as { time?: unknown; face?: unknown; vector?: unknown };
    if (
      typeof frame.time !== "number" ||
      !Array.isArray(frame.vector) ||
      frame.vector.length !== 512 ||
      !frame.vector.every((x) => typeof x === "number")
    ) {
      continue;
    }
    frames.push({
      time: frame.time,
      face: typeof frame.face === "number" ? frame.face : 0,
      vector: frame.vector as number[],
    });
  }
  return { duration: typeof media.duration === "number" ? media.duration : 0, frames };
}

export interface WorkVideo {
  url: string;
  width: number;
  height: number;
  duration: number;
  moments: BrollMoment[];
  /** The stock found for each moment, by the moment's index. */
  stock: Record<string, StockHit[]>;
}

export async function loadStep(ctx: QueryCtx, runStepId: Id<"runSteps">, stage: "match" | "look") {
  const found = await stepAt(ctx, runStepId, stage);
  if (!found) return null;
  const { step, run } = found;
  const node = (run.nodes as AutomationNode[]).find((candidate) => candidate.id === step.nodeId);
  if (!node || node.kind !== "broll") return null;
  return { step, run, node };
}

/** Every `step` moments apart, so a long list is sampled evenly. */
export function spread<T>(items: T[], most: number): { item: T; index: number }[] {
  const all = items.map((item, index) => ({ item, index }));
  if (all.length <= most) return all;
  const step = all.length / most;
  return Array.from({ length: most }, (_, i) => all[Math.floor(i * step)]);
}

export function vectorsOf(result: unknown) {
  const texts = new Map<string, number[]>();
  const stills = new Map<string, number[]>();
  const answer = (result ?? {}) as { texts?: unknown; pictures?: unknown };
  for (const raw of Array.isArray(answer.texts) ? answer.texts : []) {
    const one = raw as { text?: unknown; vector?: unknown };
    if (typeof one.text === "string" && Array.isArray(one.vector)) {
      texts.set(one.text, one.vector as number[]);
    }
  }
  for (const raw of Array.isArray(answer.pictures) ? answer.pictures : []) {
    const one = raw as { url?: unknown; vector?: unknown };
    if (typeof one.url === "string" && Array.isArray(one.vector)) {
      stills.set(one.url, one.vector as number[]);
    }
  }
  return { texts, stills };
}

// What the picture model reads for a moment: CLIP's own way of naming a picture.
export const lookWords = (show: string) => `a photo of ${show}`;
