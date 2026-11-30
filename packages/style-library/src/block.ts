import {
  type BlockFieldValue,
  TOOLKIT_SOUNDS,
  type ToolkitBlock,
  type ToolkitSound,
} from "@takewon/step-catalog";

import type { PieceBody, StyleEntry } from "./types";

/**
 * Blocks: effects written as their own HTML, which the toolkit draws as sent (its
 * /v1/video/motion "type": "block"). An entry is a block when its body holds `block`.
 */

/** What a step sends the toolkit for one block. */
export interface BlockPiece {
  type: "block";
  block: ToolkitBlock;
  fields: Record<string, BlockFieldValue>;
  start: number;
  duration?: number;
  layer?: "front" | "behind";
  sound?: ToolkitSound | null;
}

export interface BlockPieceOptions {
  start: number;
  duration?: number;
  /** The values of its fill-in fields; a field left out takes its default. */
  fields?: Record<string, BlockFieldValue>;
  layer?: "front" | "behind";
  /** Another sound, or null for none. Left out: the entry's own sound. */
  sound?: ToolkitSound | null;
}

const SOUNDS = new Set<string>(TOOLKIT_SOUNDS);

/** The block an entry draws, or null when the toolkit draws it with its own code. */
export function blockOf(entry: StyleEntry): ToolkitBlock | null {
  const body = entry.body as Partial<PieceBody>;
  return body.block?.html ? body.block : null;
}

/** Fields the block needs that have no value and no default. */
export function missingBlockFields(
  block: ToolkitBlock,
  values: Record<string, BlockFieldValue> = {},
): string[] {
  return (block.fields ?? [])
    .filter((field) => {
      if (field.optional) return false;
      const value = values[field.name] ?? field.default;
      return value === undefined || value === "" || (Array.isArray(value) && value.length === 0);
    })
    .map((field) => field.name);
}

/**
 * The piece a step sends the toolkit to draw `entry`. The entry's name, length and sound go
 * with the block, so the toolkit picks the same defaults the library shows.
 */
export function blockPiece(entry: StyleEntry, options: BlockPieceOptions): BlockPiece {
  const block = blockOf(entry);
  if (!block) throw new Error(`${entry.name} is not a block.`);
  const missing = missingBlockFields(block, options.fields);
  if (missing.length > 0) {
    throw new Error(`${entry.name} needs its ${missing.join(", ").replaceAll("_", " ")}.`);
  }
  const body = entry.body as Partial<PieceBody>;
  const sound = block.sound ?? (body.sound && SOUNDS.has(body.sound) ? body.sound : null);
  return {
    type: "block",
    block: {
      ...block,
      name: block.name ?? entry.name.slice(0, 80),
      seconds: block.seconds ?? body.seconds,
      sound: sound as ToolkitSound | null,
    },
    fields: options.fields ?? {},
    start: options.start,
    ...(options.duration !== undefined ? { duration: options.duration } : {}),
    ...(options.layer ? { layer: options.layer } : {}),
    ...(options.sound !== undefined ? { sound: options.sound } : {}),
  };
}
