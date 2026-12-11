import { ConvexError } from "convex/values";
import { components } from "../_generated/api";
import type { Doc } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { isMember, requireMember } from "./authz";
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

/** Tables of accounts each member connects for themselves, found by member. */
type MemberConnectionTable =
  | "dropboxConnections"
  | "oneDriveConnections"
  | "googleDriveConnections"
  | "microsoftConnections"
  | "googleMeetConnections";

/** What a member is told when they have not connected that account yet. */
const CONNECT_FIRST: Record<MemberConnectionTable, string> = {
  dropboxConnections: "Connect your Dropbox first.",
  oneDriveConnections: "Connect your OneDrive first.",
  googleDriveConnections: "Connect your Google Drive first.",
  microsoftConnections: "Connect your Microsoft account first.",
  googleMeetConnections: "Connect your Google account first.",
};

/** The calling member's own connection on the team, or null when they have none. */
export async function myConnection<T extends MemberConnectionTable>(
  ctx: QueryCtx,
  table: T,
  organizationId: string,
): Promise<Doc<T> | null>;
export async function myConnection(
  ctx: QueryCtx,
  table: MemberConnectionTable,
  organizationId: string,
) {
  const { userId } = await requireMember(ctx, organizationId);
  return await ctx.db
    .query(table)
    .withIndex("by_member", (q) => q.eq("organizationId", organizationId).eq("userId", userId))
    .unique();
}

/** The calling member's own connection on the team; refuses when they have not connected. */
export async function requireConnection<T extends MemberConnectionTable>(
  ctx: QueryCtx,
  table: T,
  organizationId: string,
): Promise<Doc<T>> {
  const row = await myConnection(ctx, table, organizationId);
  if (!row) throw new ConvexError({ code: "not_connected", message: CONNECT_FIRST[table] });
  return row;
}

/**
 * Whether an account that just signed in may be saved for this member, as the result
 * Settings shows: "not_member" when they left the team, "taken" when the account is
 * connected on another team, "taken_here" when a teammate has it. Null: go ahead.
 * `holders` are the connections already made with the same account.
 */
export async function refuseAccount(
  ctx: Pick<MutationCtx, "runQuery">,
  args: { organizationId: string; userId: string },
  holders: { organizationId: string; userId: string }[],
): Promise<"not_member" | "taken" | "taken_here" | null> {
  const role = await ctx.runQuery(components.betterAuth.members.roleFor, {
    userId: args.userId,
    organizationId: args.organizationId,
  });
  if (!role) return "not_member";
  // One account belongs to one team, so each file or recording has one home.
  for (const one of holders) {
    if (one.organizationId !== args.organizationId) return "taken";
    if (one.userId !== args.userId) return "taken_here";
  }
  return null;
}

/** Tables of connected accounts, listed by team. */
type TeamConnectionTable = MemberConnectionTable;

/**
 * What a Settings card starts from: the viewer, their own connection on the team and the
 * teammates also connected (shown by `show` with their member name). Null for a stranger.
 */
export async function teamConnections<T extends TeamConnectionTable, Shown>(
  ctx: QueryCtx,
  table: T,
  organizationId: string,
  show: (one: Doc<T>) => Shown,
): Promise<{
  userId: string;
  mine: Doc<T> | null;
  others: (Shown & { memberName: string | null })[];
} | null>;
export async function teamConnections<Shown>(
  ctx: QueryCtx,
  table: TeamConnectionTable,
  organizationId: string,
  show: (one: Doc<TeamConnectionTable>) => Shown,
) {
  if (!(await isMember(ctx, organizationId))) return null;
  const { userId } = await requireMember(ctx, organizationId);
  const connections = await ctx.db
    .query(table)
    .withIndex("by_organization", (q) => q.eq("organizationId", organizationId))
    .take(50);
  const mine = connections.find((one) => one.userId === userId) ?? null;
  return { userId, mine, others: await othersOnTeam(ctx, connections, userId, show) };
}

/** Tables of files brought in or sent out, listed newest first by team. */
type TeamLogTable =
  | "dropboxImports"
  | "dropboxSends"
  | "oneDriveImports"
  | "oneDriveSends"
  | "googleDriveImports"
  | "googleDriveSends"
  | "googleMeetImports"
  | "microsoftImports"
  | "zoomImports";

/** The team's newest rows of a log, at most `limit`. */
export async function latestOnTeam<T extends TeamLogTable>(
  ctx: QueryCtx,
  table: T,
  organizationId: string,
  limit: number,
): Promise<Doc<T>[]>;
export async function latestOnTeam(
  ctx: QueryCtx,
  table: TeamLogTable,
  organizationId: string,
  limit: number,
) {
  return await ctx.db
    .query(table)
    .withIndex("by_organization", (q) => q.eq("organizationId", organizationId))
    .order("desc")
    .take(limit);
}
