/**
 * "Follow the speaker" after Clips. The two fit together on their own, with nothing to
 * set: a Clips step that hands its clips straight to Follow the speaker cuts them in the
 * video's own shape (so there is a whole wide picture to follow someone across), and
 * Follow the speaker then makes them in the platform's shape unless a shape was picked.
 */
import { type Frame, frameName, getPlatform } from "./clips";
import type { AutomationEdge, AutomationNode } from "./graph";
import { FAILURE_WAY } from "./logic";

/** The step that reframes a video to follow whoever is talking (toolkit /v1/video/reframe). */
export const FOLLOW_SPEAKER_STEP = "video-reframe";

/** A step that cuts clips for a platform: Clips for a platform, or Best Moments. */
export const cutsClips = (node: AutomationNode | undefined): node is AutomationNode =>
  node?.kind === "clips" || node?.kind === "moments";

const isFollow = (node: AutomationNode | undefined) =>
  node?.kind === "step" && node.stepId === FOLLOW_SPEAKER_STEP && !node.off;

/** True when the Clips or Best Moments step `clipsId` hands its clips to Follow the speaker. */
export function clipsKeepShape(
  clipsId: string,
  nodes: AutomationNode[],
  edges: AutomationEdge[],
): boolean {
  return edges.some(
    (edge) =>
      edge.source === clipsId &&
      edge.branch !== FAILURE_WAY &&
      isFollow(nodes.find((node) => node.id === edge.target)),
  );
}

/**
 * The Follow the speaker step that the Clips step `clipsId` can do its work for, so each
 * clip is followed straight from its stretch of the video: one save instead of a cut and
 * then a reframe. Only when the Clips step hands its clips to that one step and nothing
 * else, that step takes only those clips, and it has no way for when it fails (which
 * would hand the clips on as they were cut). Null otherwise.
 */
export function followedInClips(
  clipsId: string,
  nodes: AutomationNode[],
  edges: AutomationEdge[],
): AutomationNode | null {
  const clips = nodes.find((node) => node.id === clipsId);
  if (clips?.kind !== "clips" || clips.off) return null;
  const out = edges.filter((edge) => edge.source === clipsId && edge.branch !== FAILURE_WAY);
  const targets = new Set(out.map((edge) => edge.target));
  if (targets.size !== 1) return null;
  const follow = nodes.find((node) => node.id === out[0].target);
  if (!follow || !isFollow(follow)) return null;
  const into = edges.filter((edge) => edge.target === follow.id);
  if (into.some((edge) => edge.source !== clipsId)) return null;
  if (edges.some((edge) => edge.source === follow.id && edge.branch === FAILURE_WAY)) return null;
  return follow;
}

/** A Follow the speaker request that works on one clip's stretch of the whole video. */
export function followRange(
  request: Record<string, unknown>,
  clip: { source: string; start: number; seconds: number },
): Record<string, unknown> {
  const round = (value: number) => Math.round(value * 1000) / 1000;
  return {
    ...request,
    video_url: clip.source,
    start: round(clip.start),
    end: round(clip.start + clip.seconds),
  };
}

/**
 * The shape Follow the speaker should make when it is left unpicked: the platform shape
 * of the Clips step right before it. Null when there is none to take.
 */
export function followShapeFrom(
  node: AutomationNode,
  nodes: AutomationNode[],
  edges: AutomationEdge[],
): Exclude<Frame, "original"> | null {
  if (!isFollow(node)) return null;
  for (const edge of edges) {
    if (edge.target !== node.id || edge.branch === FAILURE_WAY) continue;
    const source = nodes.find((candidate) => candidate.id === edge.source);
    if (!cutsClips(source)) continue;
    const frame = getPlatform(source.input.platform)?.frame;
    if (frame && frame !== "original") return frame;
  }
  return null;
}

/**
 * The line shown under Follow the speaker's shape setting when it takes the shape from the
 * Clips step before it, keyed by that setting. Empty when it does not.
 */
export function followShapeLine(
  node: AutomationNode,
  nodes: AutomationNode[],
  edges: AutomationEdge[],
): Record<string, string> {
  const frame = followShapeFrom(node, nodes, edges);
  if (!frame) return {};
  const clips = edges
    .filter((edge) => edge.target === node.id)
    .map((edge) => nodes.find((candidate) => candidate.id === edge.source))
    .find(cutsClips);
  const platform = getPlatform(clips?.input.platform)?.name ?? "platform";
  return {
    aspect: `Automatic. Makes the ${frameName(frame).toLowerCase()} shape ${platform} clips need. Pick one to use your own instead.`,
  };
}
