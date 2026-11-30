import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { internalMutation, mutation, query, type QueryCtx } from "./_generated/server";
import { components } from "./_generated/api";
import { MANAGER_ROLES, requireMember } from "./lib/authz";
import {
  type BrandKit,
  checkedKit,
  clientKit,
  KIT_PATHS,
  kitFromBrand,
  kitRow,
  kitValue,
  resolveBrandKit,
  teamKit,
  writeKit,
} from "./lib/brandKits";
import { brandKitValidator } from "./schema";

/**
 * The Brand page: the team's kit and one per client. A client's kit holds only what is
 * different; everything it leaves out comes from the team's (convex/lib/brandKits.ts).
 * Owners and admins change the team's kit; anyone on the team changes a client's, as with
 * the rest of a client.
 */

const fail = (code: string, message: string): never => {
  throw new ConvexError({ code, message });
};

/** How many settings a kit has filled in, counting the music library as one. */
function filled(kit: BrandKit): number {
  return (
    KIT_PATHS.filter((path) => kitValue(kit, path)).length +
    (kit.colors?.extra?.length ? 1 : 0) +
    (kit.music?.length ? 1 : 0)
  );
}

/** What a kit's row on the Brand page shows: its logo, colours, fonts and how full it is. */
function summary(kit: BrandKit) {
  return {
    logo: kitValue(kit, "logos.full") ?? kitValue(kit, "logos.mark") ?? null,
    colors: (["primary", "accent", "background", "text"] as const).flatMap(
      (key) => kit.colors?.[key] ?? [],
    ),
    heading: kitValue(kit, "fonts.heading") ?? null,
    filled: filled(kit),
    of: KIT_PATHS.length + 2,
  };
}

async function teamName(ctx: QueryCtx, organizationId: string): Promise<string> {
  const name = await ctx.runQuery(components.betterAuth.deletion.teamName, { organizationId });
  return name ?? "Your team";
}

/** The team's kit and its clients' kits, for the Brand page. */
export const list = query({
  args: { organizationId: v.string() },
  handler: async (ctx, args) => {
    const { role } = await requireMember(ctx, args.organizationId);
    const team = await teamKit(ctx, args.organizationId);
    const clients = await ctx.db
      .query("clients")
      .withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId))
      .take(200);
    const rows = await Promise.all(
      clients.map(async (client) => {
        const own = await clientKit(ctx, client);
        // What the row shows is what the client's videos get: its own over the team's.
        const finished = await resolveBrandKit(ctx, {
          organizationId: args.organizationId,
          clientId: client._id,
        });
        return {
          clientId: client._id,
          name: client.name,
          ...summary(finished.kit),
          filled: filled(own),
        };
      }),
    );
    return {
      team: { name: await teamName(ctx, args.organizationId), ...summary(team) },
      clients: rows.sort((a, b) => a.name.localeCompare(b.name)),
      canEditTeam: MANAGER_ROLES.includes(role),
    };
  },
});

/**
 * One kit for the Brand page: what it sets itself, the finished kit its videos get, and
 * where each setting of that came from. A client's kit also says what the team's gives it.
 * Null when the client is gone or is another team's.
 */
export const get = query({
  args: { organizationId: v.string(), clientId: v.optional(v.id("clients")) },
  handler: async (ctx, args) => {
    const { role } = await requireMember(ctx, args.organizationId);
    let client: Doc<"clients"> | null = null;
    if (args.clientId) {
      client = await ctx.db.get(args.clientId);
      if (!client || client.organizationId !== args.organizationId) return null;
    }
    const own = client ? await clientKit(ctx, client) : await teamKit(ctx, args.organizationId);
    const finished = await resolveBrandKit(ctx, {
      organizationId: args.organizationId,
      clientId: client?._id ?? null,
    });
    return {
      name: client ? client.name : await teamName(ctx, args.organizationId),
      clientId: client?._id ?? null,
      own,
      finished: finished.kit,
      sources: finished.sources,
      team: client ? await teamKit(ctx, args.organizationId) : null,
      // A client's kit is changed like the rest of the client: by anyone on the team.
      canEdit: client ? true : MANAGER_ROLES.includes(role),
    };
  },
});

/**
 * Saves a kit as typed: the team's (no client) or one client's. Each part is checked; an
 * empty one is left out, so for a client it comes from the team's kit again.
 */
export const save = mutation({
  args: {
    organizationId: v.string(),
    clientId: v.optional(v.id("clients")),
    kit: brandKitValidator,
  },
  handler: async (ctx, args) => {
    const { userId } = await requireMember(
      ctx,
      args.organizationId,
      args.clientId ? undefined : MANAGER_ROLES,
    );
    let clientId: Id<"clients"> | null = null;
    let saved: BrandKit;
    if (args.clientId) {
      const client = await ctx.db.get(args.clientId);
      if (!client || client.organizationId !== args.organizationId) {
        return fail("not_found", "That client is gone.");
      }
      clientId = client._id;
      saved = await clientKit(ctx, client);
    } else {
      saved = await teamKit(ctx, args.organizationId);
    }
    const kit = await checkedKit(ctx, args.organizationId, args.kit, saved);
    await writeKit(ctx, args.organizationId, clientId, kit, userId);
  },
});

/**
 * Gives every team and client that still keeps its brand the old way a kit row with the
 * same settings. Nothing needs it, since a team without a row is read the old way, but
 * once it has run the old fields can go. Run in batches: pass back `cursor` until done.
 */
export const copyOldBrands = internalMutation({
  args: {
    table: v.union(v.literal("teamSettings"), v.literal("clients")),
    cursor: v.optional(v.union(v.string(), v.null())),
  },
  handler: async (ctx, args) => {
    const page =
      args.table === "teamSettings"
        ? await ctx.db
            .query("teamSettings")
            .paginate({ cursor: args.cursor ?? null, numItems: 100 })
        : await ctx.db.query("clients").paginate({ cursor: args.cursor ?? null, numItems: 100 });
    let copied = 0;
    for (const row of page.page) {
      const clientId = args.table === "clients" ? (row._id as Id<"clients">) : null;
      if (await kitRow(ctx, row.organizationId, clientId)) continue;
      const kit = kitFromBrand(
        row.brand,
        args.table === "clients" ? (row.music ?? []) : (row as Doc<"teamSettings">).music,
      );
      if (Object.keys(kit).length === 0) continue;
      await writeKit(ctx, row.organizationId, clientId, kit, "copy-old-brands");
      copied += 1;
    }
    return { copied, cursor: page.isDone ? null : page.continueCursor };
  },
});
