import {
  BUILTIN_ENTRIES,
  builtinEntry,
  captionStyleEntry,
  checkDraft,
  checkEditStyleDraft,
  DRAFT_FOR,
  DRAFT_KINDS,
  DRAFT_PLACES,
  EDIT_BROLL,
  EDIT_PACES,
  EDIT_SHAPES,
  EDIT_SOUNDS,
  entryBrief,
  entryDetail,
  lookEntry,
  parseId,
  STYLE_KINDS,
  searchEntries,
  type StyleEntry,
} from "@takewon/style-library";
import { ConvexError, type Infer, v } from "convex/values";

import type { Doc } from "../_generated/dataModel";
import {
  internalMutation,
  internalQuery,
  type MutationCtx,
  mutation,
  type QueryCtx,
  query,
} from "../_generated/server";
import { MANAGER_ROLES, requireMember, type TeamRole } from "../lib/authz";
import { captionSetupOf } from "../lib/captions";
import { teamLooksOf } from "../lib/looks";

/**
 * The Style Library as a team sees it: Takewon's own entries (in code, packages/
 * style-library), the entries its people, the team and its clients saved (styleEntries),
 * and what the team saved before the library existed (saved looks, saved caption styles),
 * shown as entries as they are. A person's own entries are seen by them alone.
 */

export const MAX_SAVED_ENTRIES = 1000;

/** A saved entry as the package's shape. */
export function savedEntry(doc: Doc<"styleEntries">): StyleEntry {
  const owner: StyleEntry["owner"] =
    doc.level === "profile"
      ? { level: "profile", organizationId: doc.organizationId, userId: doc.userId ?? "" }
      : doc.level === "client"
        ? { level: "client", organizationId: doc.organizationId, clientId: doc.clientId ?? "" }
        : { level: "team", organizationId: doc.organizationId };
  return {
    id: `saved:${doc._id}`,
    kind: doc.kind as StyleEntry["kind"],
    ...(doc.kitKind ? { kitKind: doc.kitKind as StyleEntry["kitKind"] } : {}),
    name: doc.name,
    summary: doc.summary,
    whenToUse: doc.whenToUse,
    whenNotTo: doc.whenNotTo,
    tags: doc.tags,
    owner,
    preview: doc.preview ?? null,
    status: doc.status,
    version: doc.version,
    body: (doc.body ?? {}) as Record<string, unknown>,
    ...(doc.assets ? { assets: doc.assets } : {}),
  };
}

/** Every entry the caller can see in the team, Takewon's own first. */
export async function teamEntries(
  ctx: QueryCtx,
  organizationId: string,
  userId: string,
): Promise<StyleEntry[]> {
  const saved = await ctx.db
    .query("styleEntries")
    .withIndex("by_organization", (q) => q.eq("organizationId", organizationId))
    .take(MAX_SAVED_ENTRIES);
  const mine = saved.filter((doc) => doc.level !== "profile" || doc.userId === userId);

  const looks = await teamLooksOf(ctx, organizationId);
  const settings = await ctx.db
    .query("teamSettings")
    .withIndex("by_organization", (q) => q.eq("organizationId", organizationId))
    .unique();
  const captionStyles = settings?.captions?.styles ?? [];

  return [
    ...BUILTIN_ENTRIES,
    ...mine.map(savedEntry),
    ...looks.map((look) => lookEntry({ ...look, _id: look._id })),
    ...captionStyles.map((style) =>
      captionStyleEntry(organizationId, settings!._id, {
        name: style.name,
        look: style.look as Record<string, unknown>,
      }),
    ),
  ];
}

/** The client names a team's client entries belong to, by client id. */
async function clientNames(ctx: QueryCtx, entries: StyleEntry[]) {
  const names: Record<string, string> = {};
  for (const entry of entries) {
    if (entry.owner.level !== "client" || names[entry.owner.clientId]) continue;
    const id = ctx.db.normalizeId("clients", entry.owner.clientId);
    const client = id ? await ctx.db.get(id) : null;
    if (client) names[entry.owner.clientId] = client.name;
  }
  return names;
}

/** The whole library for the Effects page, drafts included so they can be approved. */
export const list = query({
  args: { organizationId: v.string() },
  handler: async (ctx, { organizationId }) => {
    const { userId } = await requireMember(ctx, organizationId);
    const entries = await teamEntries(ctx, organizationId, userId);
    return { entries, clients: await clientNames(ctx, entries) };
  },
});

/** One entry the caller can see in the team, or null. */
export async function teamEntry(
  ctx: QueryCtx,
  organizationId: string,
  userId: string,
  id: string,
): Promise<StyleEntry | null> {
  const parsed = parseId(id);
  if (!parsed) return null;
  if (parsed.source === "builtin") return builtinEntry(id);
  const entries = await teamEntries(ctx, organizationId, userId);
  return entries.find((entry) => entry.id === id) ?? null;
}

/** One entry by id, or null when the team has no such entry. */
export const get = query({
  args: { organizationId: v.string(), id: v.string() },
  handler: async (ctx, { organizationId, id }) => {
    const { userId } = await requireMember(ctx, organizationId);
    return teamEntry(ctx, organizationId, userId, id);
  },
});

// ---------------------------------------------------------------------------------------
// For the agent and AI apps connected over MCP: entries in short, to pick one for a video.

/** How many entries one search returns at most. */
export const SEARCH_LIMIT = 20;

const searchArgs = {
  organizationId: v.string(),
  query: v.optional(v.string()),
  kind: v.optional(v.union(...STYLE_KINDS.map((kind) => v.literal(kind)))),
  limit: v.optional(v.number()),
};

async function searchFor(
  ctx: QueryCtx,
  userId: string,
  args: { organizationId: string; query?: string; kind?: StyleEntry["kind"]; limit?: number },
) {
  const entries = await teamEntries(ctx, args.organizationId, userId);
  const found = searchEntries(entries, { query: args.query, kind: args.kind });
  const limit = Math.max(1, Math.min(SEARCH_LIMIT, Math.floor(args.limit ?? 10)));
  return { total: found.length, entries: found.slice(0, limit).map(entryBrief) };
}

async function detailFor(ctx: QueryCtx, organizationId: string, userId: string, id: string) {
  const entry = await teamEntry(ctx, organizationId, userId, id);
  return entry ? entryDetail(entry) : null;
}

/** Effects, styles and kits that match words and a kind, best first, in short. */
export const search = query({
  args: searchArgs,
  handler: async (ctx, args) => {
    const { userId } = await requireMember(ctx, args.organizationId);
    return searchFor(ctx, userId, args);
  },
});

export const searchAs = internalQuery({
  args: { ...searchArgs, userId: v.string() },
  handler: (ctx, { userId, ...args }) => searchFor(ctx, userId, args),
});

/** One entry told in full for the agent, or null. */
export const detail = query({
  args: { organizationId: v.string(), id: v.string() },
  handler: async (ctx, { organizationId, id }) => {
    const { userId } = await requireMember(ctx, organizationId);
    return detailFor(ctx, organizationId, userId, id);
  },
});

export const detailAs = internalQuery({
  args: { organizationId: v.string(), userId: v.string(), id: v.string() },
  handler: (ctx, { organizationId, userId, id }) => detailFor(ctx, organizationId, userId, id),
});

// ---------------------------------------------------------------------------------------
// Drafts: the agent writes a new effect, and it waits as a draft until a person approves it.

/** How many drafts a team keeps waiting at once. */
export const MAX_DRAFTS = 50;

const said = (code: string, message: string): never => {
  throw new ConvexError({ code, message });
};

const draftArgs = {
  organizationId: v.string(),
  kind: v.union(...DRAFT_KINDS.map((kind) => v.literal(kind))),
  name: v.string(),
  summary: v.string(),
  whenToUse: v.string(),
  whenNotTo: v.optional(v.string()),
  tags: v.optional(v.array(v.string())),
  place: v.optional(v.union(...DRAFT_PLACES.map((place) => v.literal(place)))),
  seconds: v.optional(v.number()),
  sound: v.optional(v.union(v.string(), v.null())),
  block: v.any(),
  for: v.optional(v.union(...DRAFT_FOR.map((one) => v.literal(one)))),
};

type DraftArgs = Infer<ReturnType<typeof v.object<typeof draftArgs>>>;

async function saveDraft(ctx: MutationCtx, userId: string, args: DraftArgs) {
  const { organizationId, for: owner, ...draft } = args;
  const checked = checkDraft(draft);
  if (!checked.ok) said("invalid", checked.reason);
  const { body, ...card } = (checked as Extract<typeof checked, { ok: true }>).draft;
  return insertDraft(ctx, { organizationId, userId, owner, card, body });
}

/** Keeps a checked draft for the team, or for the person alone, within the team's limits. */
export async function insertDraft(
  ctx: MutationCtx,
  {
    organizationId,
    userId,
    owner,
    card,
    body,
  }: {
    organizationId: string;
    userId: string;
    owner: "team" | "me" | undefined;
    card: {
      kind: string;
      name: string;
      summary: string;
      whenToUse: string;
      whenNotTo: string;
      tags: string[];
    };
    body: unknown;
  },
) {
  const saved = await ctx.db
    .query("styleEntries")
    .withIndex("by_organization", (q) => q.eq("organizationId", organizationId))
    .take(MAX_SAVED_ENTRIES);
  if (saved.length >= MAX_SAVED_ENTRIES) said("full", "The team's library is full.");
  if (saved.filter((doc) => doc.status === "draft").length >= MAX_DRAFTS) {
    said(
      "full",
      `${MAX_DRAFTS} drafts are waiting. Approve or delete some on the Effects page first.`,
    );
  }
  const id = await ctx.db.insert("styleEntries", {
    organizationId,
    level: owner === "me" ? "profile" : "team",
    ...(owner === "me" ? { userId } : {}),
    ...card,
    status: "draft",
    version: 1,
    body,
    createdBy: userId,
    updatedAt: Date.now(),
  });
  return { id: `saved:${id}`, name: card.name };
}

/** Saves an effect the agent wrote as a draft, for the team or for the person alone. */
export const draft = mutation({
  args: draftArgs,
  handler: async (ctx, args) => {
    const { userId } = await requireMember(ctx, args.organizationId);
    return saveDraft(ctx, userId, args);
  },
});

export const draftAs = internalMutation({
  args: { ...draftArgs, userId: v.string() },
  handler: (ctx, { userId, ...args }) => saveDraft(ctx, userId, args),
});

const editStyleDraftArgs = {
  organizationId: v.string(),
  name: v.string(),
  summary: v.string(),
  whenToUse: v.string(),
  whenNotTo: v.optional(v.string()),
  tags: v.optional(v.array(v.string())),
  filmed: v.optional(v.string()),
  pace: v.optional(v.union(...EDIT_PACES.map((one) => v.literal(one)))),
  captions: v.optional(v.string()),
  graphics: v.optional(v.string()),
  plan: v.optional(v.boolean()),
  behind: v.optional(v.boolean()),
  punchIns: v.optional(v.boolean()),
  broll: v.optional(v.union(...EDIT_BROLL.map((one) => v.literal(one)))),
  brollLook: v.optional(v.union(v.literal("full"), v.literal("window"))),
  grade: v.optional(
    v.object({
      brightness: v.optional(v.number()),
      contrast: v.optional(v.number()),
      saturation: v.optional(v.number()),
      warmth: v.optional(v.number()),
    }),
  ),
  sounds: v.optional(v.union(...EDIT_SOUNDS.map((one) => v.literal(one)))),
  music: v.optional(v.boolean()),
  shapes: v.optional(v.array(v.union(...EDIT_SHAPES.map((one) => v.literal(one))))),
  for: v.optional(v.union(...DRAFT_FOR.map((one) => v.literal(one)))),
};

type EditStyleDraftArgs = Infer<ReturnType<typeof v.object<typeof editStyleDraftArgs>>>;

async function saveEditStyleDraft(ctx: MutationCtx, userId: string, args: EditStyleDraftArgs) {
  const { organizationId, for: owner, ...draft } = args;
  const setup = await captionSetupOf(ctx, organizationId);
  const checked = checkEditStyleDraft(
    draft,
    setup.styles.map((style) => style.name),
  );
  if (!checked.ok) said("invalid", checked.reason);
  const { body, ...card } = (checked as Extract<typeof checked, { ok: true }>).draft;
  return insertDraft(ctx, { organizationId, userId, owner, card, body });
}

/**
 * Saves an edit style described in words (the agent, or an AI app) as a draft: the cut,
 * captions, motion style, B-Roll, grade, sounds and music, checked like a built-in style.
 */
export const draftEditStyle = mutation({
  args: editStyleDraftArgs,
  handler: async (ctx, args) => {
    const { userId } = await requireMember(ctx, args.organizationId);
    return saveEditStyleDraft(ctx, userId, args);
  },
});

export const draftEditStyleAs = internalMutation({
  args: { ...editStyleDraftArgs, userId: v.string() },
  handler: (ctx, { userId, ...args }) => saveEditStyleDraft(ctx, userId, args),
});

/** A saved draft of the team's, and whether the caller may approve or delete it. */
async function draftFor(
  ctx: MutationCtx,
  organizationId: string,
  id: string,
  caller: { userId: string; role: TeamRole },
) {
  const parsed = parseId(id);
  const docId = parsed?.source === "saved" ? ctx.db.normalizeId("styleEntries", parsed.id) : null;
  const doc = docId ? await ctx.db.get(docId) : null;
  const visible =
    doc &&
    doc.organizationId === organizationId &&
    (doc.level !== "profile" || doc.userId === caller.userId);
  if (!doc || !visible) return said("not_found", "That effect isn't in your team's library.");
  const manager = MANAGER_ROLES.includes(caller.role);
  const own = doc.level === "profile" && doc.userId === caller.userId;
  return { doc, manager, own };
}

/**
 * Approves a draft: it joins the library for everyone it is for. A team draft needs a team
 * owner or admin; a draft for one person is theirs to approve.
 */
export const approve = mutation({
  args: { organizationId: v.string(), id: v.string() },
  handler: async (ctx, { organizationId, id }) => {
    const caller = await requireMember(ctx, organizationId);
    const { doc, manager, own } = await draftFor(ctx, organizationId, id, caller);
    if (doc.status !== "draft") return null;
    if (!own && !manager) said("forbidden", "Only a team owner or admin can approve it.");
    await ctx.db.patch(doc._id, {
      status: "approved",
      approvedBy: caller.userId,
      updatedAt: Date.now(),
    });
    await ctx.db.insert("styleEntryVersions", {
      organizationId,
      entryId: doc._id,
      version: doc.version,
      name: doc.name,
      body: doc.body,
      savedBy: caller.userId,
      at: Date.now(),
    });
    return null;
  },
});

/** Deletes a draft: the person who asked for it, or a team owner or admin. */
export const discard = mutation({
  args: { organizationId: v.string(), id: v.string() },
  handler: async (ctx, { organizationId, id }) => {
    const caller = await requireMember(ctx, organizationId);
    const { doc, manager } = await draftFor(ctx, organizationId, id, caller);
    if (doc.status !== "draft") said("approved", "It is approved, so it is kept.");
    if (!manager && doc.createdBy !== caller.userId) {
      said(
        "forbidden",
        "Only the person who asked for it, or a team owner or admin, can delete it.",
      );
    }
    await ctx.db.delete(doc._id);
    return null;
  },
});

/** Whether the caller may approve and delete drafts for the whole team. */
export const canApprove = query({
  args: { organizationId: v.string() },
  handler: async (ctx, { organizationId }) => {
    const { role } = await requireMember(ctx, organizationId);
    return MANAGER_ROLES.includes(role);
  },
});
