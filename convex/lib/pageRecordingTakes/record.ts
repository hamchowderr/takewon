import { v, type ObjectType } from "convex/values";
import { internal } from "../../_generated/api";
import type { Doc, Id } from "../../_generated/dataModel";
import { requireMember } from "../authz";
import { cleanPageUrl, isUnderWay, RECORDING_LIMITS } from "../pageRecording";
import { recordingPool } from "../pools";
import { fail } from "./common";
import { canUseSignIn } from "./signIns";
import type { MutationCtx } from "../../_generated/server";

/** The video's other lines, in order, cut to what the agent reads (nearest lines first). */
export function scriptAround(
  takes: { _id: Id<"storyboardTakes">; line: string }[],
  takeId: Id<"storyboardTakes">,
  max = 3000,
): string {
  const at = takes.findIndex((one) => one._id === takeId);
  const kept = new Set<number>();
  let size = 0;
  for (let gap = 1; gap < takes.length; gap++) {
    for (const index of [at - gap, at + gap]) {
      const line = takes[index]?.line.trim();
      if (!line || index === at || kept.has(index) || size + line.length > max) continue;
      kept.add(index);
      size += line.length + 1;
    }
  }
  return [...kept]
    .sort((a, b) => a - b)
    .map((index) => takes[index].line.trim())
    .join("\n");
}

export const recordArgs = {
  takeId: v.id("storyboardTakes"),
  url: v.optional(v.string()),
  notes: v.optional(v.string()),
  signInId: v.optional(v.union(v.null(), v.id("recordingSignIns"))),
  again: v.optional(v.boolean()),
  findAnother: v.optional(v.boolean()),
  /** Answers "Which site is this about?": the agent finds the page there. */
  site: v.optional(v.object({ url: v.string(), share: v.optional(v.boolean()) })),
};

type Site = { url: string; share: boolean };

/** The page and site a request names, cleaned; an address that is not a web page is refused. */
export function pageAddresses(args: { url?: string; site?: { url: string; share?: boolean } }): {
  url: string;
  site?: Site;
} {
  const given = (args.url ?? "").trim();
  // Left empty, the agent finds the page.
  const url = given ? cleanPageUrl(given) : "";
  if (url === null) return fail("invalid_input", "Give the page's web address, starting https://.");
  if (!args.site) return { url };
  const siteUrl = cleanPageUrl(args.site.url.trim());
  if (!siteUrl) return fail("invalid_input", "Give the site's web address, starting https://.");
  return { url, site: { url: siteUrl, share: args.site.share === true } };
}

/** A saved sign-in the person may record with, from their team. */
async function usableSignIn(
  ctx: MutationCtx,
  signInId: Id<"recordingSignIns">,
  organizationId: string,
  userId: string,
): Promise<Id<"recordingSignIns">> {
  const signIn = await ctx.db.get(signInId);
  if (!signIn || signIn.organizationId !== organizationId) {
    return fail("not_found", "That saved sign-in is gone.");
  }
  if (!canUseSignIn(signIn, userId)) {
    return fail(
      "forbidden",
      `${signIn.name} is a teammate's own sign-in. Pick your own, or ask them to share it with the team.`,
    );
  }
  if (signIn.status !== "saved") {
    return fail("invalid_input", `Finish signing in to ${signIn.name} first.`);
  }
  return signIn._id;
}

type Before = Doc<"takeRecordings"> | null;

/** Refuses a take that is being recorded, or a record-again with no saved clicks. */
export function checkCanStart(before: Before, again: boolean): void {
  if (before && isUnderWay(before.status)) {
    fail("busy", "This take is already being recorded.");
  }
  if (again && !before?.steps?.length) {
    fail("invalid_input", "This take has no saved clicks yet. Record it first.");
  }
}

/** The page to open: the old one when recording again, none when the agent searches. */
export function pageToOpen(
  before: Before,
  ask: { again: boolean; findAnother: boolean; url: string; site?: Site },
): string {
  if (ask.again && before) return before.url;
  if (ask.findAnother || ask.site) return "";
  return ask.url;
}

/** What a new request clears on a take recorded before. Recording again keeps the old path. */
export function clearedFor(
  before: Doc<"takeRecordings">,
  again: boolean,
  findAnother: boolean,
): Partial<Doc<"takeRecordings">> {
  if (again) return {};
  const avoid = findAnother ? [...(before.avoid ?? []), before.url].slice(-10) : undefined;
  return { steps: undefined, previewId: undefined, pageTitle: undefined, avoid };
}

export async function recordTake(
  ctx: MutationCtx,
  args: ObjectType<typeof recordArgs>,
): Promise<Id<"takeRecordings">> {
  const take = await ctx.db.get(args.takeId);
  if (!take) return fail("not_found", "That take is gone.");
  const { userId } = await requireMember(ctx, take.organizationId);
  if (!take.parts.includes("recording")) {
    return fail("invalid_input", "This take has no page recording. Add one to the take first.");
  }
  const { url, site } = pageAddresses(args);
  const notes = (args.notes ?? "").trim().slice(0, RECORDING_LIMITS.notes);
  const signInId = args.signInId
    ? await usableSignIn(ctx, args.signInId, take.organizationId, userId)
    : undefined;
  const before = await ctx.db
    .query("takeRecordings")
    .withIndex("by_take", (q) => q.eq("takeId", take._id))
    .unique();
  const again = args.again === true;
  checkCanStart(before, again);
  const findAnother = !again && args.findAnother === true && Boolean(before?.url);
  // A new page or a new search makes the picture of the old one out of date.
  if (!again && before?.previewId) await ctx.storage.delete(before.previewId);
  const fields = {
    url: pageToOpen(before, { again, findAnother, url, site }),
    // Kept only for the search it answers; a later search or recording leaves it out.
    site,
    notes,
    signInId,
    status: "queued" as const,
    problem: undefined,
    again,
    requestedBy: userId,
    updatedAt: Date.now(),
  };
  let recordingId: Id<"takeRecordings">;
  if (before) {
    // A new path is worked out from the page given now; recording again keeps the old one.
    await ctx.db.patch(before._id, { ...fields, ...clearedFor(before, again, findAnother) });
    recordingId = before._id;
  } else {
    recordingId = await ctx.db.insert("takeRecordings", {
      ...fields,
      organizationId: take.organizationId,
      storyboardId: take.storyboardId,
      takeId: take._id,
    });
  }
  await recordingPool.enqueueAction(
    ctx,
    internal.library.pageRecordings.make,
    { recordingId },
    { onComplete: internal.library.pageRecordings.ended, context: { recordingId } },
  );
  return recordingId;
}
