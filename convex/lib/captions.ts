import { type CaptionSetup, NO_CAPTION_SETUP } from "@takewon/automation-core";
import type { QueryCtx } from "../_generated/server";

/**
 * The team's captions from Settings: word fixes, saved styles and the style for each
 * shape. This is the one place the team's caption look is kept: Settings > Captions, the
 * team's brand kit and Style Setup all read and save it (kitPicks.ts), and a client's or a
 * person's brand kit can pick its own on top. Every caption step reads it through here.
 */
export async function captionSetupOf(ctx: QueryCtx, organizationId: string): Promise<CaptionSetup> {
  const settings = await ctx.db
    .query("teamSettings")
    .withIndex("by_organization", (q) => q.eq("organizationId", organizationId))
    .first();
  return (settings?.captions as CaptionSetup | undefined) ?? NO_CAPTION_SETUP;
}
