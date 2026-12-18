import { type Bucket, listObjects } from "./bucket";

/** Whether `candidate` is `wanted` or a free name made from it, such as "Clip (2).mp4". */
export function isCopyName(candidate: string, wanted: string): boolean {
  if (candidate === wanted) return true;
  const dot = wanted.lastIndexOf(".");
  const stem = dot > 0 ? wanted.slice(0, dot) : wanted;
  const ending = dot > 0 ? wanted.slice(dot) : "";
  if (!candidate.startsWith(`${stem} (`) || !candidate.endsWith(`)${ending}`)) return false;
  return /^\d+$/.test(candidate.slice(stem.length + 2, candidate.length - ending.length - 1));
}

/**
 * The name of a copy of `from` already in `folder` (inside the team's folder): one named
 * `wanted`, or a free name made from it, with the same size. A keep that the backend cut
 * off part way left it there; using it keeps a second try from making "(2)" copies.
 */
export async function copiedBefore(
  team: Bucket,
  whole: Bucket,
  from: string,
  folder: string,
  wanted: string,
): Promise<string | null> {
  const source = (await listObjects(whole, from, 1)).find((object) => object.key === from);
  if (!source) return null;
  const there = await listObjects(team, folder, 1);
  const copy = there.find((object) => {
    const name = object.key.slice(folder.length);
    return !name.includes("/") && isCopyName(name, wanted) && object.size === source.size;
  });
  return copy ? copy.key.slice(folder.length) : null;
}
