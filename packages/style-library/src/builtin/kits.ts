import { THUMBNAIL_KITS } from "@takewon/step-catalog";

import type { StyleEntry } from "../types";

/**
 * Takewon's own kits. Each kit lives next to the step that uses it (the thumbnail kits in
 * the step catalog) and is shown here as it is, never copied.
 */
export const BUILTIN_KITS: StyleEntry[] = THUMBNAIL_KITS.map((kit) => ({
  ...kit,
  group: "Thumbnails",
  preview: null,
  body: { ...kit.body },
}));
