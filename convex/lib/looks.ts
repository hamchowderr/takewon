import { BUILTIN_LOOKS_KITS, builtinEntry, frameLookFromKit } from "@takewon/style-library";

import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";

/** The team's saved looks, oldest first: the first is the one a blank step uses. */
export async function teamLooksOf(
  ctx: Pick<QueryCtx, "db">,
  organizationId: string,
): Promise<Doc<"teamLooks">[]> {
  return await ctx.db
    .query("teamLooks")
    .withIndex("by_organization", (q) => q.eq("organizationId", organizationId))
    .take(100);
}

/**
 * What the Match A Saved Look step's `look` setting becomes for a run: the named look as
 * JSON (the team's first one when left blank), or one of Takewon's looks kits by name. A
 * name no look has is left as it is, so the step says plainly that there is no look by
 * that name.
 */
export function lookSettingFor(looks: Doc<"teamLooks">[], setting: unknown): string {
  const name = typeof setting === "string" ? setting.trim() : "";
  if (name.startsWith("{")) return name;
  const same = (other: string) => other.toLowerCase() === name.toLowerCase();
  const look = name ? looks.find((one) => same(one.name)) : looks[0];
  if (look) return JSON.stringify(look.frame);
  // Takewon's own looks kits, when the team has no saved look of that name.
  const kit = name ? BUILTIN_LOOKS_KITS.find((one) => same(one.name)) : undefined;
  const frame = kit ? frameLookFromKit(kit, builtinEntry) : null;
  return frame ? JSON.stringify(frame) : name;
}

/** Deletes a look's LUT file (lookLuts.ts), if it has one and it is still stored. */
export async function forgetLutFile(ctx: MutationCtx, file: Id<"_storage"> | undefined) {
  if (file && (await ctx.db.system.get(file))) await ctx.storage.delete(file);
}
