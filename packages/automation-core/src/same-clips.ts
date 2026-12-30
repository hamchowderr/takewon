/**
 * Branches that make the same files. TikTok, Instagram Reels and YouTube Shorts all take
 * vertical clips of up to 3 min, so a Clips for a platform step for each, with the same
 * steps after it, cuts and edits the same clips three times. One branch serves them all.
 */
import { formatLimit, frameName, getPlatform } from "./clips";
import { type AutomationEdge, type AutomationNode } from "./graph";
import { typeNameOf } from "./registry";

/** What decides a platform's clips: their shape, longest length and largest picture. */
function clipsKey(platform: unknown): string | null {
  const spec = getPlatform(platform);
  if (!spec) return null;
  const box = "box" in spec ? spec.box : undefined;
  return JSON.stringify([spec.frame, spec.maxSeconds, box ?? null]);
}

/** A step and everything after it, with the platform left out of Clips steps. */
function branchSignature(
  id: string,
  nodes: Map<string, AutomationNode>,
  edges: readonly AutomationEdge[],
  seen: Set<string> = new Set(),
): string {
  const node = nodes.get(id);
  if (!node || seen.has(id)) return id;
  seen.add(id);
  const settings =
    node.kind === "clips"
      ? Object.fromEntries(Object.entries(node.input).filter(([key]) => key !== "platform"))
      : node.input;
  const after = edges
    .filter((edge) => edge.source === id)
    .map((edge) => `${edge.branch ?? ""}>${branchSignature(edge.target, nodes, edges, seen)}`)
    .sort();
  return `${typeNameOf(node)}${JSON.stringify(settings)}[${after.join(",")}]`;
}

/**
 * One sentence for each set of Clips for a platform steps that start from the same place
 * and make the same files: same kind of clips, same steps after them. Empty when none do.
 */
export function sameClipsNotes(
  nodes: readonly AutomationNode[],
  edges: readonly AutomationEdge[],
): string[] {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const groups = new Map<string, AutomationNode[]>();
  for (const node of nodes) {
    if (node.kind !== "clips") continue;
    const key = clipsKey(node.input.platform);
    if (!key) continue;
    const from = edges
      .filter((edge) => edge.target === node.id)
      .map((edge) => `${edge.source}:${edge.branch ?? ""}`)
      .sort()
      .join(",");
    const group = `${from}|${key}|${branchSignature(node.id, byId, edges)}`;
    groups.set(group, [...(groups.get(group) ?? []), node]);
  }
  const notes: string[] = [];
  for (const same of groups.values()) {
    if (same.length < 2) continue;
    const spec = getPlatform(same[0].input.platform)!;
    const names = same.map((node) => String(node.input.platform));
    const list = `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
    notes.push(
      `${list} take the same clips (${frameName(spec.frame).toLowerCase()}, up to ${formatLimit(
        spec.maxSeconds,
      )}), so the branches from ${same.map((node) => node.id).join(", ")} make the same files. Keep one of them for all of these platforms and remove the others.`,
    );
  }
  return notes;
}
