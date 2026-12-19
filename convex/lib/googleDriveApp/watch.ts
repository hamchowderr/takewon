import { v, type ObjectType } from "convex/values";
import { internal } from "../../_generated/api";
import type { Id } from "../../_generated/dataModel";
import { type ActionCtx } from "../../_generated/server";
import { googleReady } from "../googleOAuth";
import { DRIVE_ITEM_FIELDS, type DriveItem, pickDriveFile } from "../googleDrive";
import { DRIVE_PAGE, CHANGE_PAGES, ALL_DRIVES, driveGet, startToken } from "./drive";
import { fileArgs } from "./import";
import { accessTokenFor } from "./tokens";

interface ChangesPage {
  changes?: { fileId?: string; removed?: boolean; file?: DriveItem }[];
  nextPageToken?: string;
  newStartPageToken?: string;
}

export const checkArgs = { connectionId: v.id("googleDriveConnections") };

/** The files a page of changes adds to the watched folders. */
export function addedTo(watched: Set<string>, body: ChangesPage) {
  return (body.changes ?? []).flatMap((change) => {
    if (change.removed || !change.file) return [];
    const file = pickDriveFile(change.file);
    return file?.parents.some((one) => watched.has(one)) ? [file] : [];
  });
}

/** Imports what changed in the watched folders since the saved token, keeping each new token. */
async function importChanges(
  ctx: ActionCtx,
  connectionId: Id<"googleDriveConnections">,
  token: string,
  from: string,
  watched: Set<string>,
) {
  let pageToken = from;
  for (let page = 0; page < CHANGE_PAGES; page++) {
    const body = await driveGet<ChangesPage>(token, "changes", {
      pageToken,
      pageSize: String(DRIVE_PAGE),
      spaces: "drive",
      fields: `nextPageToken,newStartPageToken,changes(fileId,removed,file(${DRIVE_ITEM_FIELDS}))`,
      ...ALL_DRIVES,
    });
    for (const file of addedTo(watched, body)) {
      await ctx.runMutation(internal.integrations.googleDrive.startImport, {
        connectionId,
        file: fileArgs(file),
      });
    }
    const next = body.nextPageToken ?? body.newStartPageToken;
    if (next) {
      pageToken = next;
      await ctx.runMutation(internal.integrations.googleDrive.saveChangesToken, {
        connectionId,
        changesToken: next,
      });
    }
    if (!body.nextPageToken) return;
  }
}

export async function checkDriveChanges(ctx: ActionCtx, args: ObjectType<typeof checkArgs>) {
  if (!googleReady()) return;
  const row = await ctx.runQuery(internal.integrations.googleDrive.connection, args);
  if (!row || row.signInLostAt !== undefined || !row.autoImport) return;
  const folders = await ctx.runQuery(internal.integrations.googleDrive.watchedFolders, args);
  if (folders.length === 0) return;
  let token: string;
  try {
    token = await accessTokenFor(ctx, row._id);
  } catch {
    return;
  }
  try {
    if (row.changesToken) {
      const watched = new Set(folders.map((one) => one.folderId));
      await importChanges(ctx, row._id, token, row.changesToken, watched);
    } else {
      await ctx.runMutation(internal.integrations.googleDrive.saveChangesToken, {
        connectionId: row._id,
        changesToken: await startToken(token),
      });
    }
  } catch {
    // Drive out of reach: the next check starts from the same place.
  }
}
