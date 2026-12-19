// The steps of "pull in" for one ticked Dropbox folder: check it is still there, watch
// it, and bring in the files already in it.
import { ConvexError } from "convex/values";
import { internal } from "../_generated/api";
import type { ActionCtx } from "../_generated/server";
import { type DropboxEntry, pickFile } from "./dropbox";
import { type ListPage, MAX_BRING, type Mine, rpc } from "./dropboxApi";

const gone = (asked: string) =>
  new ConvexError({ code: "not_found", message: `${asked} is not in your Dropbox any more.` });

/** A ticked path as Dropbox wants it: "" for the whole Dropbox, null when it is not a path. */
export function askedPath(asked: string): string | null {
  const path = asked === "/" ? "" : asked.replace(/\/+$/, "");
  return path && !path.startsWith("/") ? null : path;
}

/** The folder's path as Dropbox shows it, looked up again rather than taken on trust. */
export async function folderPath(
  token: string,
  found: Mine,
  path: string,
  asked: string,
): Promise<string> {
  if (!path) return path;
  const meta = await rpc(token, found.row, "files/get_metadata", { path });
  const entry = (meta.ok ? await meta.json() : {}) as DropboxEntry;
  if (entry[".tag"] !== "folder") throw gone(asked);
  return entry.path_display ?? path;
}

/** Watches the folder from now on, unless it is watched already. */
export async function watchFolder(
  ctx: ActionCtx,
  token: string,
  found: Mine,
  path: string,
  asked: string,
): Promise<void> {
  const latest = await rpc(token, found.row, "files/list_folder/get_latest_cursor", {
    path,
    recursive: false,
    include_deleted: false,
  });
  const cursor = ((latest.ok ? await latest.json() : {}) as { cursor?: string }).cursor;
  if (!cursor) throw gone(asked);
  const already = found.folders.some((one) => one.pathLower === (path || "/").toLowerCase());
  if (already) return;
  await ctx.runMutation(internal.integrations.dropboxFolders.saveFolder, {
    connectionId: found.row._id,
    path: path || "/",
    cursor,
    recursive: false,
  });
}

type Brought = { started: number; more: boolean };

/** Brings in the files of one listed page, up to the most one pull may start. */
async function bringInPage(
  ctx: ActionCtx,
  found: Mine,
  page: ListPage,
  sofar: Brought,
): Promise<Brought> {
  let { started } = sofar;
  for (const entry of page.entries ?? []) {
    const file = pickFile(entry);
    if (!file) continue;
    if (started >= MAX_BRING) return { started, more: true };
    const outcome = await ctx.runMutation(internal.integrations.dropboxImport.startImport, {
      connectionId: found.row._id,
      file,
    });
    if (outcome === "no_toolkit") {
      throw new ConvexError({
        code: "no_toolkit",
        message: "Connect your toolkit first, so there is somewhere for files to go.",
      });
    }
    if (outcome === "started") started++;
  }
  return { started, more: false };
}

/** Brings in the files right in the folder, page by page, adding to what was started. */
export async function bringInFolder(
  ctx: ActionCtx,
  token: string,
  found: Mine,
  path: string,
  started: number,
): Promise<Brought> {
  let brought: Brought = { started, more: false };
  let response = await rpc(token, found.row, "files/list_folder", {
    path,
    recursive: false,
    include_deleted: false,
    limit: 2000,
  });
  for (let page = 0; page < 10 && response.ok; page++) {
    const body = (await response.json()) as ListPage;
    brought = await bringInPage(ctx, found, body, brought);
    if (brought.more || !body.has_more || !body.cursor) break;
    response = await rpc(token, found.row, "files/list_folder/continue", { cursor: body.cursor });
  }
  return brought;
}
