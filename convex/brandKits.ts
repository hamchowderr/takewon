import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { mutation, query, type QueryCtx } from "./_generated/server";
import { components } from "./_generated/api";
import { MANAGER_ROLES, requireMember } from "./lib/authz";
import {
  type BrandKit,
  checkedKit,
  clientKit,
  KIT_PATHS,
  type KitOwner,
  kitValue,
  personKit,
  personOnCamera,
  resolveBrandKit,
  TEAM_OWNER,
  teamKit,
  writeKit,
} from "./lib/brandKits";
import { checkKitPicks } from "./lib/kitPicks";
import { membersOf } from "./lib/members";
import { brandKitValidator } from "./schema";

/**
 * The Brand page: the team's kit, one per client and your own. A client's kit and yours
 * hold only what is different; everything they leave out comes from the team's
 * (convex/lib/brandKits.ts). Owners and admins change the team's kit; anyone on the team
 * changes a client's, as with the rest of a client; only you change your own.
 *
 * A team of one sees only the team's kit, as its own, so nobody fills in two.
 */

const fail = (code: string, message: string): never => {
  throw new ConvexError({ code, message });
};

/** How many settings a kit has filled in, counting the music library as one. */
function filled(kit: BrandKit): number {
  return (
    KIT_PATHS.filter((path) => kitValue(kit, path)).length +
    (kit.colors?.extra?.length ? 1 : 0) +
    (kit.music?.length ? 1 : 0) +
    Object.values(kit.person ?? {}).filter(Boolean).length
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
    const { role, userId } = await requireMember(ctx, args.organizationId);
    const team = await teamKit(ctx, args.organizationId);
    const solo = (await membersOf(ctx, args.organizationId)).length <= 1;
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
    // Your kit, as your "Brand: Me" work gets it: yours over the team's.
    const mine = solo
      ? null
      : {
          ...summary(
            (await resolveBrandKit(ctx, { organizationId: args.organizationId, asUserId: userId }))
              .kit,
          ),
          filled: filled(await personKit(ctx, args.organizationId, userId)),
        };
    return {
      team: { name: await teamName(ctx, args.organizationId), ...summary(team) },
      mine,
      clients: rows.sort((a, b) => a.name.localeCompare(b.name)),
      canEditTeam: MANAGER_ROLES.includes(role),
    };
  },
});

/**
 * One kit for the Brand page: what it sets itself, the finished kit its videos get, and
 * where each setting of that came from. A client's kit and yours also say what the team's
 * gives them. Null when the client is gone or is another team's.
 */
export const get = query({
  args: {
    organizationId: v.string(),
    clientId: v.optional(v.id("clients")),
    // Your own kit on this team, for "Brand: Me".
    mine: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const { role, userId } = await requireMember(ctx, args.organizationId);
    if (args.mine) {
      const finished = await resolveBrandKit(ctx, {
        organizationId: args.organizationId,
        asUserId: userId,
      });
      return {
        name: "My",
        clientId: null,
        mine: true,
        own: await personKit(ctx, args.organizationId, userId),
        finished: finished.kit,
        sources: finished.sources,
        team: await teamKit(ctx, args.organizationId),
        // What lower thirds show when the kit leaves the name or title empty.
        onCamera: await personOnCamera(ctx, args.organizationId, userId),
        canEdit: true,
      };
    }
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
      mine: false,
      own,
      finished: finished.kit,
      sources: finished.sources,
      team: client ? await teamKit(ctx, args.organizationId) : null,
      onCamera: null,
      // A client's kit is changed like the rest of the client: by anyone on the team.
      canEdit: client ? true : MANAGER_ROLES.includes(role),
    };
  },
});

/**
 * Saves a kit as typed: the team's, one client's, or your own. Each part is checked; an
 * empty one is left out, so for a client or for you it comes from the team's kit again.
 * Who someone is on camera is kept only in their own kit.
 */
export const save = mutation({
  args: {
    organizationId: v.string(),
    clientId: v.optional(v.id("clients")),
    mine: v.optional(v.boolean()),
    kit: brandKitValidator,
  },
  handler: async (ctx, args) => {
    if (args.mine && args.clientId) fail("invalid_input", "Pick your kit or a client's.");
    const { userId } = await requireMember(
      ctx,
      args.organizationId,
      args.clientId || args.mine ? undefined : MANAGER_ROLES,
    );
    let owner: KitOwner = TEAM_OWNER;
    let saved: BrandKit;
    if (args.clientId) {
      const client = await ctx.db.get(args.clientId);
      if (!client || client.organizationId !== args.organizationId) {
        return fail("not_found", "That client is gone.");
      }
      owner = { clientId: client._id as Id<"clients">, userId: null };
      saved = await clientKit(ctx, client);
    } else if (args.mine) {
      owner = { clientId: null, userId };
      saved = await personKit(ctx, args.organizationId, userId);
    } else {
      saved = await teamKit(ctx, args.organizationId);
    }
    const { person, ...rest } = args.kit;
    const input = args.mine && person ? { ...rest, person } : rest;
    const kit = await checkedKit(ctx, args.organizationId, input, saved);
    await checkKitPicks(ctx, args.organizationId, kit, saved);
    await writeKit(ctx, args.organizationId, owner, kit, userId);
  },
});

/**
 * For the "Brand: Me" pickers on automations and uploads: whether you can pick your own
 * kit (not on a team of one, which has only the team's), who you are, and everyone's
 * names, so an automation another person set to their kit says whose it is.
 */
export const picker = query({
  args: { organizationId: v.string() },
  handler: async (ctx, args) => {
    const { userId } = await requireMember(ctx, args.organizationId);
    const members = await membersOf(ctx, args.organizationId);
    return {
      canUseMine: members.length > 1,
      you: userId,
      people: members.map(({ userId: id, name }) => ({ userId: id, name })),
    };
  },
});
