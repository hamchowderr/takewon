import { type CaptionSetup, type MotionSetup, tidyCaptionSetup } from "@takewon/automation-core";
import {
  builtinEntry,
  captionStyleEntry,
  parseId,
  type StyleEntry,
  withCaptionKit,
  withTitlesKit,
} from "@takewon/style-library";
import { ConvexError } from "convex/values";

import type { Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { savedEntry } from "../style/styleLibrary";
import { type BrandKit, resolveBrandKit, TEAM_OWNER, teamKit, writeKit } from "./brandKits";
import { captionSetupOf } from "./captions";
import { DEFAULT_PARALLEL_JOBS } from "./queue";

/**
 * A brand kit's picks from the library: the caption kit (a caption look for each shape) and
 * the titles kit (lower third, title and chapter designs). The kit keeps only the library
 * entry's id, so a change to the entry shows up in every kit that picks it.
 */
export const KIT_PICKS = { captions: "caption", titles: "titles" } as const;
export type KitPick = keyof typeof KIT_PICKS;

/** Who a piece of work is for: a client, one person ("Brand: Me"), or the team. */
export type Work = {
  organizationId: string;
  clientId?: Id<"clients"> | null;
  brandUserId?: string | null;
};

/**
 * One library entry by id that a team may use: Takewon's own, one it saved, or one of its
 * saved caption styles. Never another team's.
 */
async function entryOf(
  ctx: QueryCtx,
  organizationId: string,
  id: string,
): Promise<StyleEntry | null> {
  const parsed = parseId(id);
  if (!parsed) return null;
  if (parsed.source === "builtin") return builtinEntry(id);
  if (parsed.id.includes(":caption:")) {
    const settings = await ctx.db
      .query("teamSettings")
      .withIndex("by_organization", (q) => q.eq("organizationId", organizationId))
      .first();
    for (const style of settings?.captions?.styles ?? []) {
      const entry = captionStyleEntry(organizationId, settings!._id, {
        name: style.name,
        look: style.look as Record<string, unknown>,
      });
      if (entry.id === id) return entry;
    }
    return null;
  }
  const docId = ctx.db.normalizeId("styleEntries", parsed.id);
  const doc = docId ? await ctx.db.get(docId) : null;
  if (!doc || doc.organizationId !== organizationId || doc.status !== "approved") return null;
  return savedEntry(doc);
}

/** The kit entry a brand kit picked, with every entry it points at, ready to apply. */
async function pickedKit(
  ctx: QueryCtx,
  organizationId: string,
  pick: KitPick,
  id: string | undefined,
): Promise<{ kit: StyleEntry; parts: (id: string) => StyleEntry | null } | null> {
  if (!id) return null;
  const kit = await entryOf(ctx, organizationId, id);
  if (!kit || kit.kind !== "kit" || kit.kitKind !== KIT_PICKS[pick]) return null;
  const items = Array.isArray(kit.body.items) ? (kit.body.items as { ref: string }[]) : [];
  const parts = new Map<string, StyleEntry>();
  for (const item of items) {
    const entry = await entryOf(ctx, organizationId, item.ref);
    if (entry) parts.set(item.ref, entry);
  }
  return { kit, parts: (ref) => parts.get(ref) ?? null };
}

/**
 * Refuses a pick that is not a kit of the right kind the team can use, in plain words.
 * An entry that was already picked and has since gone is kept, so saving other changes
 * still works; runs skip it.
 */
export async function checkKitPicks(
  ctx: QueryCtx,
  organizationId: string,
  kit: BrandKit,
  saved: BrandKit = {},
): Promise<void> {
  for (const pick of Object.keys(KIT_PICKS) as KitPick[]) {
    const id = kit.kits?.[pick];
    if (!id || saved.kits?.[pick] === id) continue;
    if (!(await pickedKit(ctx, organizationId, pick, id))) {
      throw new ConvexError({
        code: "invalid_input",
        message:
          pick === "captions"
            ? "That caption kit isn't in your library. Pick another one."
            : "That titles kit isn't in your library. Pick another one.",
      });
    }
  }
}

/**
 * The captions a piece of work gets: the team's word fixes and styles from Settings, with
 * the finished kit's caption kit laid on, so its look for each shape wins.
 */
export async function captionSetupForWork(ctx: QueryCtx, work: Work): Promise<CaptionSetup> {
  const setup = await captionSetupOf(ctx, work.organizationId);
  const finished = await resolveBrandKit(ctx, {
    organizationId: work.organizationId,
    clientId: work.clientId,
    asUserId: work.brandUserId,
  });
  const picked = await pickedKit(ctx, work.organizationId, "captions", finished.kit.kits?.captions);
  return picked ? withCaptionKit(setup, picked.kit, picked.parts) : setup;
}

/** A Motion setup with the finished kit's titles kit laid on, when it picks one. */
export async function withKitTitles(
  ctx: QueryCtx,
  work: Work,
  setup: MotionSetup,
): Promise<MotionSetup> {
  const finished = await resolveBrandKit(ctx, {
    organizationId: work.organizationId,
    clientId: work.clientId,
    asUserId: work.brandUserId,
  });
  const picked = await pickedKit(ctx, work.organizationId, "titles", finished.kit.kits?.titles);
  return picked ? withTitlesKit(setup, picked.kit, picked.parts) : setup;
}

/** Saves the team's caption setup, already tidied. */
export async function saveCaptionSetup(
  ctx: MutationCtx,
  organizationId: string,
  captions: CaptionSetup,
): Promise<void> {
  const existing = await ctx.db
    .query("teamSettings")
    .withIndex("by_organization", (q) => q.eq("organizationId", organizationId))
    .first();
  if (existing) await ctx.db.patch(existing._id, { captions });
  else {
    await ctx.db.insert("teamSettings", {
      organizationId,
      maxParallelJobs: DEFAULT_PARALLEL_JOBS,
      captions,
    });
  }
}

/**
 * Keeps the team's caption look in one place. A caption kit picked on the team's own brand
 * kit is written into the team's caption setup (the style for each shape, as Settings >
 * Captions shows it) and taken off the kit, so the brand kit, Settings, Style Setup and the
 * caption step all read the same thing. Clients' and people's kits keep their own pick.
 */
export async function moveTeamCaptionKit(
  ctx: MutationCtx,
  organizationId: string,
  userId: string,
): Promise<void> {
  const kit = await teamKit(ctx, organizationId);
  const id = kit.kits?.captions;
  if (!id) return;
  const picked = await pickedKit(ctx, organizationId, "captions", id);
  if (picked) {
    const setup = withCaptionKit(
      await captionSetupOf(ctx, organizationId),
      picked.kit,
      picked.parts,
    );
    const tidied = tidyCaptionSetup(setup);
    if (!tidied.ok) throw new ConvexError({ code: "invalid_input", message: tidied.message });
    await saveCaptionSetup(ctx, organizationId, tidied.setup);
  }
  const kits = { ...kit.kits };
  delete kits.captions;
  const { kits: _old, ...rest } = kit;
  await writeKit(
    ctx,
    organizationId,
    TEAM_OWNER,
    Object.keys(kits).length > 0 ? { ...rest, kits } : rest,
    userId,
  );
}
