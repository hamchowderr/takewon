import { ConvexError, v } from "convex/values";
import { internal } from "../_generated/api";
import type { Doc } from "../_generated/dataModel";
import { action, type ActionCtx, internalMutation, internalQuery } from "../_generated/server";
import { MANAGER_ROLES, requireMember } from "../lib/authz";
import { readCookies, siteForLink } from "../lib/cookiesTxt";
import { encryptSecret } from "../lib/crypto";
import { DEFAULT_PARALLEL_JOBS } from "../lib/queue";

/**
 * The team's browser cookies for video sites (Site Sign-Ins, beside Paste a link in the
 * Library). YouTube, Vimeo, Reddit and private Instagram posts answer a server only when it
 * is signed in. With the cookies of a browser that is, the toolkit downloads from them as
 * that browser would.
 *
 * Kept per site: a paste adds or updates only the sites in it, and each site can be removed
 * on its own. Each site's cookies are encrypted (AES-256-GCM, lib/crypto.ts), never shown
 * again, and sent only with a download from that site, as it is sent (jobs.ts). Owners and
 * admins add or remove them; everyone on the team sees which sites have them.
 */

/** Big enough for a whole browser's cookies; a Convex value holds up to 1 MB. */
const MOST_CHARACTERS = 400_000;
/** All sites' cookies together, encrypted, so the team's settings stay well under 1 MB. */
const MOST_STORED = 700_000;

type Entry = NonNullable<Doc<"teamSettings">["siteCookies"]>[number];

/** The sites a cookies.txt file is for, or null when it is not one (links.test.ts). */
export function cookieSites(text: string): string[] | null {
  const read = readCookies(text, { now: 0 });
  return read.ok ? Object.keys(read.bySite) : null;
}

export const authorize = internalQuery({
  args: { organizationId: v.string() },
  handler: async (ctx, args) => await requireMember(ctx, args.organizationId, MANAGER_ROLES),
});

/** The team's stored cookies, still encrypted, for the actions below to update. */
export const stored = internalQuery({
  args: { organizationId: v.string() },
  handler: async (ctx, args) => {
    const settings = await ctx.db
      .query("teamSettings")
      .withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId))
      .first();
    return settings?.siteCookies ?? [];
  },
});

export const write = internalMutation({
  args: {
    organizationId: v.string(),
    siteCookies: v.array(
      v.object({ site: v.string(), cipher: v.string(), setBy: v.string(), setAt: v.number() }),
    ),
  },
  handler: async (ctx, { organizationId, siteCookies }) => {
    const settings = await ctx.db
      .query("teamSettings")
      .withIndex("by_organization", (q) => q.eq("organizationId", organizationId))
      .first();
    const kept = siteCookies.length > 0 ? siteCookies : undefined;
    if (settings) {
      await ctx.db.patch(settings._id, { siteCookies: kept });
    } else if (kept) {
      await ctx.db.insert("teamSettings", {
        organizationId,
        maxParallelJobs: DEFAULT_PARALLEL_JOBS,
        siteCookies: kept,
      });
    }
  },
});

async function currentEntries(ctx: ActionCtx, organizationId: string): Promise<Entry[]> {
  return await ctx.runQuery(internal.integrations.videoCookies.stored, { organizationId });
}

/**
 * Adds the sites in a paste, or updates them; the team's other sites stay as they are.
 * The paste is mended where it can be (lib/cookiesTxt.ts); `site` names the site of
 * cookies copied as one header line. Owners and admins.
 */
export const set = action({
  args: { organizationId: v.string(), text: v.string(), site: v.optional(v.string()) },
  handler: async (ctx, args): Promise<{ sites: string[]; runOut: string[]; skipped: number }> => {
    const { userId } = await ctx.runQuery(internal.integrations.videoCookies.authorize, {
      organizationId: args.organizationId,
    });
    if (args.text.length > MOST_CHARACTERS) {
      throw new ConvexError({
        code: "invalid_input",
        message: "That is too much at once. Export the cookies of one site at a time.",
      });
    }
    const read = readCookies(args.text, { site: args.site });
    if (!read.ok) throw new ConvexError({ code: "invalid_input", message: read.problem });
    const entries = new Map(
      (await currentEntries(ctx, args.organizationId)).map((entry) => [entry.site, entry]),
    );
    const setAt = Date.now();
    for (const [site, text] of Object.entries(read.bySite)) {
      entries.set(site, { site, cipher: await encryptSecret(text), setBy: userId, setAt });
    }
    const siteCookies = [...entries.values()].sort((a, b) => a.site.localeCompare(b.site));
    if (siteCookies.reduce((sum, entry) => sum + entry.cipher.length, 0) > MOST_STORED) {
      throw new ConvexError({
        code: "invalid_input",
        message:
          "That is more cookies than a team can keep. Remove the sites you no longer bring videos in from, or export only the sites you need.",
      });
    }
    await ctx.runMutation(internal.integrations.videoCookies.write, {
      organizationId: args.organizationId,
      siteCookies,
    });
    return { sites: Object.keys(read.bySite), runOut: read.runOut, skipped: read.skipped };
  },
});

/** Removes one site's cookies, or every site's when none is named. Owners and admins. */
export const remove = action({
  args: { organizationId: v.string(), site: v.optional(v.string()) },
  handler: async (ctx, args) => {
    await ctx.runQuery(internal.integrations.videoCookies.authorize, {
      organizationId: args.organizationId,
    });
    const kept =
      args.site === undefined
        ? []
        : (await currentEntries(ctx, args.organizationId)).filter(
            (entry) => entry.site !== args.site,
          );
    await ctx.runMutation(internal.integrations.videoCookies.write, {
      organizationId: args.organizationId,
      siteCookies: kept,
    });
  },
});

/**
 * The cookies, still encrypted, for a download from one link (jobs.ts): only that site's,
 * or null when the team has none for it.
 */
export const forJob = internalQuery({
  args: { organizationId: v.string(), url: v.string() },
  handler: async (ctx, args) => {
    const site = siteForLink(args.url);
    if (!site) return null;
    const settings = await ctx.db
      .query("teamSettings")
      .withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId))
      .first();
    const entry = settings?.siteCookies?.find((one) => one.site === site);
    return entry?.cipher ?? null;
  },
});

/** Which sites the team has cookies for, and when each was added (no cookies). */
export function siteSignIns(
  settings: Doc<"teamSettings"> | null | undefined,
): { site: string; setAt: number }[] {
  return (settings?.siteCookies ?? []).map(({ site, setAt }) => ({ site, setAt }));
}
