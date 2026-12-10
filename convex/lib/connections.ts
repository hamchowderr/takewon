import { ConvexError } from "convex/values";
import { components } from "../_generated/api";
import type { Doc } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { requireMember } from "./authz";
import { randomHex } from "./crypto";

/**
 * What the integrations a member connects from Settings share: starting a sign-in,
 * using it up when the service sends them back, and how the page lists teammates and
 * what came in or went out.
 */

/** The started-sign-in tables with only the plain fields (tables/shared.ts). */
type LinkStartTable =
  "googleMeetLinkStarts" | "googleDriveLinkStarts" | "dropboxLinkStarts" | "oneDriveLinkStarts";

/** Every started-sign-in table found by its nonce, some with what the sign-in was for. */
type NonceStartTable =
  | LinkStartTable
  | "discordLinkStarts"
  | "teamsLinkStarts"
  | "zoomLinkStarts"
  | "microsoftLinkStarts";

/** The tables of chat accounts members link to themselves, one per member. */
type PersonTable = "discordPeople" | "teamsPeople" | "telegramPeople";

/** How long a started sign-in can be finished. */
const START_TTL_MS = 15 * 60 * 1000;

/**
 * Starts a sign-in for the calling member: refuses when the service is not set up on
 * this dashboard, and returns the nonce the service sends back as the state.
 */
export async function beginLink(
  ctx: MutationCtx,
  table: LinkStartTable,
  organizationId: string,
  service: { name: string; ready: boolean },
): Promise<string> {
  const { userId } = await requireMember(ctx, organizationId);
  if (!service.ready) {
    throw new ConvexError({
      code: "not_ready",
      message: `${service.name} is not set up on this dashboard yet.`,
    });
  }
  const nonce = randomHex();
  await ctx.db.insert(table, { nonce, organizationId, userId, createdAt: Date.now() });
  return nonce;
}

/** Uses up a started sign-in and returns its row. Null when it is unknown or too old. */
export async function spendLinkStart<T extends NonceStartTable>(
  ctx: MutationCtx,
  table: T,
  nonce: string,
): Promise<Doc<T> | null>;
export async function spendLinkStart(ctx: MutationCtx, table: NonceStartTable, nonce: string) {
  const row = await ctx.db
    .query(table)
    .withIndex("by_nonce", (q) => q.eq("nonce", nonce))
    .unique();
  if (!row) return null;
  await ctx.db.delete(row._id);
  if (Date.now() - row.createdAt > START_TTL_MS) return null;
  return row;
}

/** Uses up a started sign-in. Null when it is unknown or too old. */
export async function takeLinkStart(ctx: MutationCtx, table: LinkStartTable, nonce: string) {
  const row = await spendLinkStart(ctx, table, nonce);
  return row && { organizationId: row.organizationId, userId: row.userId };
}

/** Forgets the calling member's own linked chat account on a team. */
export async function unlinkMember(ctx: MutationCtx, table: PersonTable, organizationId: string) {
  const { userId } = await requireMember(ctx, organizationId);
  const anyTable: PersonTable = table;
  const row = await ctx.db
    .query(anyTable)
    .withIndex("by_member", (q) => q.eq("organizationId", organizationId).eq("userId", userId))
    .unique();
  if (row) await ctx.db.delete(row._id);
}

/** Everyone else on the team who connected, with what to show of theirs and their name. */
export async function othersOnTeam<C extends { userId: string }, Shown>(
  ctx: QueryCtx,
  connections: C[],
  userId: string,
  show: (one: C) => Shown,
): Promise<(Shown & { memberName: string | null })[]> {
  const others = [];
  for (const one of connections) {
    if (one.userId === userId) continue;
    const by = await ctx.runQuery(components.betterAuth.members.contact, { userId: one.userId });
    others.push({ ...show(one), memberName: by?.name ?? null });
  }
  return others;
}

/** A file brought in from a cloud drive, as Settings lists it. */
export function importShown<T extends Doc<"dropboxImports"> | Doc<"oneDriveImports">>(one: T) {
  return {
    _id: one._id as T["_id"],
    name: one.name,
    path: one.path,
    status: one.status,
    error: one.error ?? null,
  };
}

/** A finished file sent to a cloud drive, as Settings lists it. */
export function sendShown<T extends Doc<"dropboxSends"> | Doc<"oneDriveSends">>(one: T) {
  return {
    _id: one._id as T["_id"],
    name: one.name,
    automationName: one.automationName,
    folder: one.folder,
    size: one.size,
    offset: one.offset,
    status: one.status,
    error: one.error ?? null,
  };
}
