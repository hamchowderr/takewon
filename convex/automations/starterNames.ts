import { STARTERS } from "@takewon/automation-core";
import { v } from "convex/values";
import { internal } from "../_generated/api";
import { internalMutation } from "../_generated/server";

const PAGE = 200;

/** Each ready-made's name, by its name in lower case. */
const TITLES = new Map(STARTERS.map((starter) => [starter.name.toLowerCase(), starter.name]));

/**
 * The Title Case name for an automation still called what its ready-made was called, in
 * the old sentence case ("Clips for social" becomes "Clips For Social"), else null. A name
 * someone changed is left alone.
 */
export function titleCaseName(name: string): string | null {
  const title = TITLES.get(name.toLowerCase());
  return title && title !== name ? title : null;
}

/**
 * Gives automations made from ready-mades before their names went Title Case (2026-11-29)
 * the new names. Run once on each backend after deploying, with
 * `npx convex run automations/starterNames:titleCase`.
 */
export const titleCase = internalMutation({
  args: { cursor: v.optional(v.union(v.null(), v.string())) },
  returns: v.null(),
  handler: async (ctx, args) => {
    const page = await ctx.db.query("automations").paginate({
      cursor: args.cursor ?? null,
      numItems: PAGE,
    });
    for (const automation of page.page) {
      const name = titleCaseName(automation.name);
      if (name) await ctx.db.patch(automation._id, { name });
    }
    if (!page.isDone) {
      await ctx.scheduler.runAfter(0, internal.automations.starterNames.titleCase, {
        cursor: page.continueCursor,
      });
    }
    return null;
  },
});
