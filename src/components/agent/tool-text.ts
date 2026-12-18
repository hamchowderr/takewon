import { getNodeType } from "@takewon/automation-core";

// Small pieces of plain wording the agent chat's tool lines share.

/** A step type's name as the editor shows it. */
export function typeTitle(type: unknown): string {
  if (typeof type !== "string") return "a step";
  return getNodeType(type)?.title ?? getNodeType(`trigger:${type}`)?.title ?? "a step";
}

/** "1 file", "3 files". */
export const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** A non-empty string. */
export const isText = (item: unknown): item is string =>
  typeof item === "string" && item.length > 0;

/** A folder as people write it: "Podcasts/Raw", never with slashes at the ends. */
export function folderText(path: unknown): string {
  return isText(path)
    ? path
        .split("/")
        .map((part) => part.trim())
        .filter(Boolean)
        .join("/")
    : "";
}

/** The last part of a storage key: "Podcasts/Raw/ep12.mp4" is "ep12.mp4". */
export function fileName(key: string): string {
  return key.split("/").filter(Boolean).pop() ?? key;
}
