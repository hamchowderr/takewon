import { VARIANT_MUSIC_STEP } from "@takewon/step-catalog";
import { type AutomationEdge, type AutomationNode, NODE_GAP } from "./graph";
import type { StarterTrigger } from "./starters";

export const step = (
  id: string,
  stepId: string,
  column: number,
  row = 0,
  input: Record<string, unknown> = {},
): AutomationNode => ({
  id,
  kind: "step",
  stepId,
  input,
  position: { x: column * NODE_GAP, y: row * 150 },
});
export const approval = (column: number, input: Record<string, unknown> = {}): AutomationNode => ({
  id: "approval",
  kind: "approval",
  input,
  position: { x: column * NODE_GAP, y: 0 },
});
/** Clean Up Pauses And Retakes, first in an automation. */
export const cleanup = (input: Record<string, unknown> = {}): AutomationNode => ({
  id: "cleanup_1",
  kind: "cleanup",
  input,
  position: { x: 0, y: 0 },
});
/** Check Footage, first in an automation, before any editing. */
export const footageCheck = (input: Record<string, unknown> = {}): AutomationNode => ({
  id: "check_1",
  kind: "footage-check",
  input,
  position: { x: 0, y: 0 },
});
/**
 * Best Moments, first in an automation: the strongest moments of each video, five by
 * default, cut as clips for a platform.
 */
export const bestMoments = (input: Record<string, unknown> = {}): AutomationNode => ({
  id: "moments_1",
  kind: "moments",
  input: { platform: "Instagram Reels", count: 5, ...input },
  position: { x: 0, y: 0 },
});
/** Connects the nodes in the order given. */
export const chain = (...ids: string[]): AutomationEdge[] =>
  ids.slice(1).map((id, index) => ({ id: `${ids[index]}>${id}`, source: ids[index], target: id }));

/** The ad shapes: 9:16 for TikTok, Reels, Stories and Shorts; 4:5 for feeds; 16:9 for YouTube. */
export const AD_SHAPES: [number, number][] = [
  [1080, 1920],
  [1080, 1350],
  [1920, 1080],
];
/** "9:16" for 1080 by 1920: the shape a step makes, for its name on the canvas. */
function shapeName(width: number, height: number): string {
  const divisor = (a: number, b: number): number => (b === 0 ? a : divisor(b, a % b));
  const common = divisor(width, height);
  return `${width / common}:${height / common}`;
}

/** Fit With A Blurred Background to one ad shape, named for it so the rows tell apart. */
export const shapeStep = (id: string, column: number, row: number, [width, height]: number[]) => ({
  ...step(id, "recipe-blur-fill", column, row, { width, height }),
  label: `Fit to ${shapeName(width, height)}`,
});

/** Captions in the middle, clear of the top 14% and bottom 35% that ad buttons cover. */
export const AD_CAPTIONS = { settings: { position: "middle_center" } };

/**
 * What every ad variant becomes after its length cuts: each shape clean and captioned,
 * and each of those again with the team's background music under it. The copy without
 * music is for TikTok and Reels ads, which want their own cleared sounds added there; the
 * one with music is for everywhere else. Without music in Settings only the copies
 * without it are made.
 */
export function adFinishes(after: string, column: number) {
  const id = (name: string, row: number) => `${name}_${row + 1}`;
  const named = (node: AutomationNode, words: string, row: number) => ({
    ...node,
    label: `${words} ${shapeName(...AD_SHAPES[row])}`,
  });
  const nodes: AutomationNode[] = [
    ...AD_SHAPES.map((shape, row) => shapeStep(id("shape", row), column, row * 2 + 0.5, shape)),
    ...AD_SHAPES.map((_, row) =>
      named(
        step(id("caption", row), "video-caption", column + 1, row * 2, AD_CAPTIONS),
        "Captions",
        row,
      ),
    ),
    ...AD_SHAPES.map((_, row) =>
      named(step(id("music", row), VARIANT_MUSIC_STEP, column + 1, row * 2 + 1), "Music", row),
    ),
    ...AD_SHAPES.map((_, row) =>
      named(
        step(id("caption_music", row), VARIANT_MUSIC_STEP, column + 2, row * 2),
        "Captions and music",
        row,
      ),
    ),
  ];
  const edges = AD_SHAPES.flatMap((_, row) => [
    ...chain(after, id("shape", row), id("caption", row), id("caption_music", row)),
    ...chain(id("shape", row), id("music", row)),
  ]);
  return { nodes, edges };
}
/** The middle of the rows adFinishes uses, where the steps before it sit. */
export const AD_MIDDLE = AD_SHAPES.length - 0.5;

/** Starts once a run of the automation it is set up after ends; that one is picked later. */
export const after = (when: "done" | "failed" = "done"): StarterTrigger => ({
  kind: "finished",
  automationId: "",
  when,
});

export const IMAGE_FIRST = new Set(["image_url", "background_url"]);
