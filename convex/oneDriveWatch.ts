import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import {
  type ActionCtx,
  internalAction,
  internalMutation,
  internalQuery,
} from "./_generated/server";
import { decryptSecret } from "./lib/crypto";
import { sameSecret } from "./lib/hmac";
import { RENEW_WATCH_MS, WATCH_MS } from "./lib/microsoft";
import { joinPath, type OneDriveItem, pickOneDriveFile } from "./lib/oneDrive";
import { accessTokenFor, graphBase, ready, tokens } from "./oneDrive";
import { foldersOf, graph, ITEM_FIELDS } from "./oneDriveFiles";

/**
 * New files in watched OneDrive folders come in by themselves. Microsoft watches the
 * member's whole OneDrive (a business OneDrive can only be watched from the top) and
 * sends a notice to /onedrive/events when anything in it changes. The notice says only
 * that something changed, so the dashboard asks Graph's delta for what changed since it
 * last looked, and brings in new media whose folder is watched. Every 15 minutes a sweep
 * renews watches running out and looks again, in case a notice was lost.
 */

/** How many pages of changes one look reads; the rest wait for the next look. */
const MAX_DELTA_PAGES = 20;
/** How many of a watched folder's files one catch-up reads. */
const MAX_CATCH_UP_PAGES = 10;

/** Where Microsoft sends its notices about OneDrive changes. */
export function eventsUrl(): string {
  return `${(process.env.CONVEX_SITE_URL ?? "").replace(/\/+$/, "")}/onedrive/events`;
}

function randomText(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

/** The OneDrive connections with folders to watch. */
export const watched = internalQuery({
  args: {},
  handler: async (ctx) => {
    const rows = await ctx.db.query("oneDriveConnections").take(500);
    const out: Doc<"oneDriveConnections">[] = [];
    for (const row of rows) {
      if ((await foldersOf(ctx, row._id)).length > 0) out.push(row);
    }
    return out;
  },
});

export const bySubscription = internalQuery({
  args: { subscriptionId: v.string() },
  handler: async (ctx, args) =>
    await ctx.db
      .query("oneDriveConnections")
      .withIndex("by_subscription", (q) => q.eq("subscriptionId", args.subscriptionId))
      .take(5),
});

export const watchedFolders = internalQuery({
  args: { connectionId: v.id("oneDriveConnections") },
  handler: async (ctx, args) =>
    (await foldersOf(ctx, args.connectionId)).map((one) => ({
      folderId: one.folderId,
      path: one.path,
    })),
});

/** Forgets the watch or the place in the changes, so they are made again. */
export const clear = internalMutation({
  args: {
    connectionId: v.id("oneDriveConnections"),
    what: v.union(v.literal("watch"), v.literal("delta")),
  },
  handler: async (ctx, args) => {
    if (!(await ctx.db.get(args.connectionId))) return;
    await ctx.db.patch(
      args.connectionId,
      args.what === "watch"
        ? { subscriptionId: undefined, subscriptionExpiresAt: undefined, clientState: undefined }
        : { deltaLink: undefined },
    );
  },
});

/**
 * Asks Microsoft to tell the dashboard when the member's OneDrive changes, or renews the
 * watch it already has, then looks for new files.
 */
export const watch = internalAction({
  args: { connectionId: v.id("oneDriveConnections") },
  handler: async (ctx, args) => {
    if (!ready()) return;
    const row = await ctx.runQuery(internal.oneDrive.connection, args);
    if (!row || row.needsReconnect) return;
    let token: string;
    try {
      token = await accessTokenFor(ctx, row._id);
    } catch {
      return;
    }
    try {
      const until = new Date(Date.now() + WATCH_MS).toISOString();
      let running = false;
      if (row.subscriptionId) {
        const renewed = await graph(
          token,
          `/subscriptions/${encodeURIComponent(row.subscriptionId)}`,
          { method: "PATCH", body: JSON.stringify({ expirationDateTime: until }) },
        );
        if (renewed.ok) {
          running = true;
          await ctx.runMutation(internal.oneDrive.patchConnection, {
            connectionId: row._id,
            fields: { subscriptionExpiresAt: Date.parse(until) },
          });
        } else {
          await ctx.runMutation(internal.oneDriveWatch.clear, {
            connectionId: row._id,
            what: "watch",
          });
        }
      }
      if (!running) {
        const clientState = randomText();
        // Microsoft checks the address answers before it agrees (see http.ts).
        const made = await graph(token, "/subscriptions", {
          method: "POST",
          body: JSON.stringify({
            changeType: "updated",
            notificationUrl: eventsUrl(),
            resource: "/me/drive/root",
            expirationDateTime: until,
            clientState,
          }),
        });
        const subscription = (made.ok ? await made.json() : {}) as {
          id?: string;
          expirationDateTime?: string;
        };
        if (subscription.id) {
          await ctx.runMutation(internal.oneDrive.patchConnection, {
            connectionId: row._id,
            fields: {
              subscriptionId: subscription.id,
              subscriptionExpiresAt: Date.parse(subscription.expirationDateTime ?? until),
              clientState,
            },
          });
        }
        // Without a watch, the look every 15 minutes still brings new files in.
      }
    } catch {
      // Microsoft could not be reached; the next sweep tries again.
    }
    await ctx.runAction(internal.oneDriveWatch.check, { connectionId: row._id });
  },
});

type CheckOutcome = "off" | "started" | "no_toolkit" | "refused";

async function bring(
  ctx: ActionCtx,
  connectionId: Id<"oneDriveConnections">,
  item: OneDriveItem,
  folders: Map<string, string>,
): Promise<"no_toolkit" | "ok"> {
  const file = pickOneDriveFile(item);
  if (!file) return "ok";
  const folder = folders.get(file.folderId);
  if (folder === undefined) return "ok";
  const outcome = await ctx.runMutation(internal.oneDriveFiles.startImport, {
    connectionId,
    file: { ...file, path: joinPath(folder, file.name) },
  });
  return outcome === "no_toolkit" ? "no_toolkit" : "ok";
}

/**
 * Brings in new media in the member's watched folders. The first look marks where the
 * changes start and then reads each watched folder, so nothing added between bringing a
 * folder in and the first notice is missed; later looks read only what changed.
 */
export const check = internalAction({
  args: { connectionId: v.id("oneDriveConnections") },
  handler: async (ctx, args): Promise<CheckOutcome> => {
    if (!ready()) return "off";
    const row = await ctx.runQuery(internal.oneDrive.connection, args);
    if (!row || row.needsReconnect || !row.autoImport) return "off";
    const watching = await ctx.runQuery(internal.oneDriveWatch.watchedFolders, args);
    if (watching.length === 0) return "off";
    const folders = new Map(watching.map((one) => [one.folderId, one.path]));
    let token: string;
    try {
      token = await accessTokenFor(ctx, row._id);
    } catch {
      return "refused";
    }
    await ctx.runMutation(internal.oneDrive.patchConnection, {
      connectionId: row._id,
      fields: { lastCheckedAt: Date.now() },
    });

    let next = row.deltaLink;
    if (!next) {
      // Where the changes start, asked first so nothing slips between it and the reading.
      const latest = await graph(token, `/me/drive/root/delta?token=latest&$select=id`);
      const body = (latest.ok ? await latest.json() : {}) as { "@odata.deltaLink"?: string };
      if (!body["@odata.deltaLink"]) return "refused";
      for (const [folderId] of folders) {
        let page: string | undefined =
          `/me/drive/items/${encodeURIComponent(folderId)}/children?$top=200&$select=${ITEM_FIELDS}`;
        for (let n = 0; n < MAX_CATCH_UP_PAGES && page; n++) {
          const response = await graph(token, page);
          if (!response.ok) break;
          const listed = (await response.json()) as {
            value?: OneDriveItem[];
            "@odata.nextLink"?: string;
          };
          for (const item of listed.value ?? []) {
            if ((await bring(ctx, row._id, item, folders)) === "no_toolkit") return "no_toolkit";
          }
          page = listed["@odata.nextLink"];
        }
      }
      await ctx.runMutation(internal.oneDrive.patchConnection, {
        connectionId: row._id,
        fields: { deltaLink: body["@odata.deltaLink"] },
      });
      return "started";
    }

    for (let n = 0; n < MAX_DELTA_PAGES && next; n++) {
      const response = await graph(token, next);
      if (response.status === 410) {
        // Microsoft lost track of the place: start again from a fresh one.
        await ctx.runMutation(internal.oneDriveWatch.clear, {
          connectionId: row._id,
          what: "delta",
        });
        await ctx.scheduler.runAfter(0, internal.oneDriveWatch.check, args);
        return "started";
      }
      if (!response.ok) return "refused";
      const body = (await response.json()) as {
        value?: OneDriveItem[];
        "@odata.nextLink"?: string;
        "@odata.deltaLink"?: string;
      };
      for (const item of body.value ?? []) {
        // Without a toolkit the place is kept, so these files come in once there is one.
        if ((await bring(ctx, row._id, item, folders)) === "no_toolkit") return "no_toolkit";
      }
      next = body["@odata.nextLink"] ?? body["@odata.deltaLink"];
      if (next) {
        await ctx.runMutation(internal.oneDrive.patchConnection, {
          connectionId: row._id,
          fields: { deltaLink: next },
        });
      }
      if (body["@odata.deltaLink"]) break;
    }
    return "started";
  },
});

/**
 * Every 15 minutes: renews watches that are running out, and looks in each watched
 * OneDrive in case a notice from Microsoft was lost.
 */
export const sweep = internalAction({
  args: {},
  handler: async (ctx) => {
    if (!ready()) return;
    const rows = await ctx.runQuery(internal.oneDriveWatch.watched, {});
    for (const row of rows) {
      if (row.needsReconnect) continue;
      const running =
        row.subscriptionId && (row.subscriptionExpiresAt ?? 0) - Date.now() > RENEW_WATCH_MS;
      if (!running) {
        await ctx.scheduler.runAfter(0, internal.oneDriveWatch.watch, { connectionId: row._id });
      } else if (row.autoImport) {
        await ctx.scheduler.runAfter(0, internal.oneDriveWatch.check, { connectionId: row._id });
      }
    }
  },
});

/**
 * Change notices from Microsoft. Each names its watch and carries the secret the
 * dashboard gave that watch; a notice that does not match is ignored.
 */
export const takeEvent = internalAction({
  args: { body: v.string() },
  handler: async (ctx, args): Promise<{ status: number }> => {
    let event: { value?: { subscriptionId?: string; clientState?: string }[] };
    try {
      event = JSON.parse(args.body);
    } catch {
      return { status: 400 };
    }
    const seen = new Set<string>();
    for (const notice of event.value ?? []) {
      if (!notice.subscriptionId || seen.has(notice.subscriptionId)) continue;
      seen.add(notice.subscriptionId);
      const rows = await ctx.runQuery(internal.oneDriveWatch.bySubscription, {
        subscriptionId: notice.subscriptionId,
      });
      const row = rows.find(
        (one) => one.clientState && sameSecret(one.clientState, notice.clientState ?? ""),
      );
      if (!row) continue;
      await ctx.scheduler.runAfter(0, internal.oneDriveWatch.check, { connectionId: row._id });
    }
    // Answered quickly whatever happened, so Microsoft does not send it again.
    return { status: 202 };
  },
});

/** Ends Microsoft's watch on a OneDrive that was disconnected. */
export const unwatch = internalAction({
  args: { subscriptionId: v.string(), refreshTokenCipher: v.string() },
  handler: async (_ctx, args) => {
    if (!ready()) return;
    try {
      const token = await tokens({
        grant_type: "refresh_token",
        refresh_token: await decryptSecret(args.refreshTokenCipher),
      });
      if (!token) return;
      await fetch(`${graphBase()}/subscriptions/${encodeURIComponent(args.subscriptionId)}`, {
        method: "DELETE",
        headers: { authorization: `Bearer ${token.access_token}` },
      });
    } catch {
      // A watch nobody renews ends by itself within 30 days.
    }
  },
});
