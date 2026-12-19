import { lookNameProblem, MAX_LOOKS } from "@takewon/automation-core";
import { cubeProblem, LUT_LARGEST_BYTES, lutLinkOf, NEUTRAL_FRAME } from "@takewon/step-catalog";
import { ConvexError, v } from "convex/values";

import { internal } from "../_generated/api";
import { action, internalMutation, internalQuery, mutation } from "../_generated/server";
import { MANAGER_ROLES, requireMember } from "../lib/authz";
import { teamLooksOf } from "../lib/looks";

/**
 * # Your own LUTs
 *
 * A LUT is a colour table in a .cube file, the kind Premiere, DaVinci Resolve, Final Cut
 * and CapCut export, often bought or downloaded in packs. A team adds one as a saved look:
 * the Match A Saved Look step then grades with it (the toolkit's lut3d filter, through
 * /v1/ffmpeg/compose), in whatever shape the step makes. The file is kept in this
 * backend's file storage; its link goes in the look, and the toolkit downloads it from
 * there on each run. Checked here when it is added, so a bad file never reaches a run.
 */

function fail(code: string, message: string): never {
  throw new ConvexError({ code, message });
}

/** Where the page sends a .cube file. Owners and admins, as for every saved look. */
export const uploadUrl = mutation({
  args: { organizationId: v.string() },
  returns: v.string(),
  handler: async (ctx, args) => {
    await requireMember(ctx, args.organizationId, MANAGER_ROLES);
    return await ctx.storage.generateUploadUrl();
  },
});

export const authorize = internalQuery({
  args: { organizationId: v.string() },
  handler: async (ctx, args) => await requireMember(ctx, args.organizationId, MANAGER_ROLES),
});

/**
 * Checks the uploaded file is a .cube LUT and saves it as one of the team's looks. A file
 * that is not one is deleted and the reason thrown in plain words.
 */
export const add = action({
  args: { organizationId: v.string(), file: v.id("_storage"), name: v.string() },
  handler: async (ctx, args): Promise<{ name: string }> => {
    await ctx.runQuery(internal.style.lookLuts.authorize, { organizationId: args.organizationId });
    const blob = await ctx.storage.get(args.file);
    if (!blob) fail("not_found", "The file did not upload. Try again.");
    let problem: string | null = null;
    if (blob.size > LUT_LARGEST_BYTES) {
      problem = "It is too big. Use a .cube file under 12 MB.";
    } else {
      const bytes = new Uint8Array(await blob.arrayBuffer());
      try {
        problem = cubeProblem(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
      } catch {
        problem = "It is not a .cube LUT.";
      }
    }
    if (problem) {
      await ctx.storage.delete(args.file);
      fail("invalid_input", `That file can't be used as a LUT. ${problem}`);
    }
    const url = await ctx.storage.getUrl(args.file);
    const link = lutLinkOf(url);
    if (!link) {
      await ctx.storage.delete(args.file);
      fail("unavailable", "The file was kept at an address the server can't fetch. Try again.");
    }
    try {
      return await ctx.runMutation(internal.style.lookLuts.keep, {
        organizationId: args.organizationId,
        file: args.file,
        link,
        name: args.name,
      });
    } catch (caught) {
      // The look was not saved (a name taken, too many looks): the file goes too.
      await ctx.storage.delete(args.file);
      throw caught;
    }
  },
});

/** Saves the checked LUT as a look. Throws, in plain words, when it can't be saved. */
export const keep = internalMutation({
  args: {
    organizationId: v.string(),
    file: v.id("_storage"),
    link: v.string(),
    name: v.string(),
  },
  handler: async (ctx, args): Promise<{ name: string }> => {
    const { userId } = await requireMember(ctx, args.organizationId, MANAGER_ROLES);
    const looks = await teamLooksOf(ctx, args.organizationId);
    const name = args.name.trim();
    const problem =
      looks.length >= MAX_LOOKS
        ? `A team keeps up to ${MAX_LOOKS} looks. Remove one first.`
        : lookNameProblem(
            name,
            looks.map((one) => one.name),
          );
    if (problem) fail("invalid_input", problem);
    await ctx.db.insert("teamLooks", {
      organizationId: args.organizationId,
      name,
      frame: { ...NEUTRAL_FRAME, lut: args.link },
      lutFile: args.file,
      notes: "",
      sourceName: `${name}.cube`,
      createdBy: userId,
      at: Date.now(),
    });
    return { name };
  },
});
