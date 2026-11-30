import {
  BUILTIN_ENTRIES,
  builtinEntry,
  captionStyleEntry,
  lookEntry,
  parseId,
  type StyleEntry,
} from "@takewon/style-library";
import { v } from "convex/values";

import type { Doc } from "./_generated/dataModel";
import { type QueryCtx, query } from "./_generated/server";
import { requireMember } from "./lib/authz";
import { teamLooksOf } from "./lib/looks";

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

/** One entry by id, or null when the team has no such entry. */
export const get = query({
  args: { organizationId: v.string(), id: v.string() },
  handler: async (ctx, { organizationId, id }) => {
    const { userId } = await requireMember(ctx, organizationId);
    const parsed = parseId(id);
    if (!parsed) return null;
    if (parsed.source === "builtin") return builtinEntry(id);
    const entries = await teamEntries(ctx, organizationId, userId);
    return entries.find((entry) => entry.id === id) ?? null;
  },
});
