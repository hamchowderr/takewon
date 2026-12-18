/**
 * Captions burned in while Clips saves each clip. Clips for social and Clips that follow
 * the speaker end with Caption video, which would save every clip again only to burn its
 * captions in. When the captions come from the upload's own words, the Clips step makes
 * each clip's caption file first and burns it into the one save it makes anyway.
 */
import { followedInClips } from "./follow";
import type { AutomationEdge, AutomationNode } from "./graph";
import { FAILURE_WAY } from "./logic";

/** The step that captions a video (made the fast way, see burn-captions.ts). */
export const CAPTION_STEP = "video-caption";

/** The single step `nodeId` hands its files to by its usual way, or null. */
function onlyNext(nodeId: string, nodes: AutomationNode[], edges: AutomationEdge[]) {
  const out = edges.filter((edge) => edge.source === nodeId && edge.branch !== FAILURE_WAY);
  if (new Set(out.map((edge) => edge.target)).size !== 1) return null;
  return nodes.find((node) => node.id === out[0].target) ?? null;
}

/**
 * The Caption video step whose captions the Clips step `clipsId` can burn in as it saves
 * each clip, and the Follow the speaker step it also does the work of, if any. Only when
 * the clips (or the followed clips) go to that one Caption video step and nowhere else,
 * it takes nothing else, and it has no way for when it fails. Null otherwise.
 */
export function captionedInClips(
  clipsId: string,
  nodes: AutomationNode[],
  edges: AutomationEdge[],
): { caption: AutomationNode; follow: AutomationNode | null } | null {
  const clips = nodes.find((node) => node.id === clipsId);
  if (clips?.kind !== "clips" || clips.off) return null;
  const follow = followedInClips(clipsId, nodes, edges);
  const caption = onlyNext(follow?.id ?? clipsId, nodes, edges);
  if (caption?.kind !== "step" || caption.stepId !== CAPTION_STEP || caption.off) return null;
  const from = follow?.id ?? clipsId;
  if (edges.some((edge) => edge.target === caption.id && edge.source !== from)) return null;
  if (edges.some((edge) => edge.source === caption.id && edge.branch === FAILURE_WAY)) return null;
  return { caption, follow };
}

const ASPECTS: Record<string, [number, number]> = {
  "9:16": [9, 16],
  "1:1": [1, 1],
  "4:5": [4, 5],
  "16:9": [16, 9],
};

const even = (value: number) => Math.max(2, Math.floor(value / 2) * 2);

/**
 * The picture size Follow the speaker makes for a shape and width, worked out as the
 * toolkit does (services/v1/video/reframe.py output_size). Null for a shape it doesn't make.
 */
export function followSize(
  aspect: unknown,
  outputWidth: unknown,
): { width: number; height: number } | null {
  const ratio = typeof aspect === "string" ? ASPECTS[aspect] : undefined;
  if (!ratio) return null;
  const width = even(typeof outputWidth === "number" ? outputWidth : 1080);
  return { width, height: even(Math.round((width * ratio[1]) / ratio[0])) };
}
