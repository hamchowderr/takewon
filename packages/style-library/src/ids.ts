import { STYLE_KINDS, type StyleKind } from "./types";

/**
 * Entry ids. Takewon's own are `builtin:<kind>/<slug>`, with the slug being the name the
 * code already uses (so `builtin:motion_preset/bold-hook` is the preset steps already name
 * "bold-hook"). Saved ones are `saved:<id>`. An id never changes once given out.
 */

export const builtinId = (kind: StyleKind, slug: string) => `builtin:${kind}/${slug}`;

export const savedId = (id: string) => `saved:${id}`;

export type ParsedId =
  { source: "builtin"; kind: StyleKind; slug: string } | { source: "saved"; id: string };

const BUILTIN = /^builtin:([a-z_]+)\/([A-Za-z0-9_-]+)$/;
const SAVED = /^saved:([A-Za-z0-9_:.-]+)$/;

/** What an id points at, or null when it is not an entry id. */
export function parseId(id: string): ParsedId | null {
  const builtin = BUILTIN.exec(id);
  if (builtin) {
    const kind = builtin[1] as StyleKind;
    return STYLE_KINDS.includes(kind) ? { source: "builtin", kind, slug: builtin[2]! } : null;
  }
  const saved = SAVED.exec(id);
  return saved ? { source: "saved", id: saved[1]! } : null;
}
