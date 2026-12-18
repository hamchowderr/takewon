// The OneDrive folders a member watches.
import type { Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";

/** How many folders one member can watch. */
export const MAX_FOLDERS = 100;

export async function foldersOf(
  ctx: Pick<QueryCtx, "db">,
  connectionId: Id<"oneDriveConnections">,
) {
  return await ctx.db
    .query("oneDriveFolders")
    .withIndex("by_connection", (q) => q.eq("connectionId", connectionId))
    .take(MAX_FOLDERS);
}

/** Stops watching every folder of a OneDrive connection. */
export async function forgetFolders(ctx: MutationCtx, connectionId: Id<"oneDriveConnections">) {
  for (const one of await foldersOf(ctx, connectionId)) await ctx.db.delete(one._id);
}
