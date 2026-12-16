import { v, type ObjectType } from "convex/values";
import { internal } from "../../_generated/api";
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

export async function checkDriveChanges(ctx: ActionCtx, args: ObjectType<typeof checkArgs>) {
  if (!googleReady()) return;
  const row = await ctx.runQuery(internal.googleDrive.connection, args);
  if (!row || row.signInLostAt !== undefined || !row.autoImport) return;
  const folders = await ctx.runQuery(internal.googleDrive.watchedFolders, args);
  if (folders.length === 0) return;
  let token: string;
  try {
    token = await accessTokenFor(ctx, row._id);
  } catch {
    return;
  }
  try {
    if (!row.changesToken) {
      await ctx.runMutation(internal.googleDrive.saveChangesToken, {
        connectionId: row._id,
        changesToken: await startToken(token),
      });
      return;
    }
    const watched = new Set(folders.map((one) => one.folderId));
    let pageToken = row.changesToken;
    for (let page = 0; page < CHANGE_PAGES; page++) {
      const body = await driveGet<ChangesPage>(token, "changes", {
        pageToken,
        pageSize: String(DRIVE_PAGE),
        spaces: "drive",
        fields: `nextPageToken,newStartPageToken,changes(fileId,removed,file(${DRIVE_ITEM_FIELDS}))`,
        ...ALL_DRIVES,
      });
      for (const change of body.changes ?? []) {
        if (change.removed || !change.file) continue;
        const file = pickDriveFile(change.file);
        if (!file || !file.parents.some((one) => watched.has(one))) continue;
        await ctx.runMutation(internal.googleDrive.startImport, {
          connectionId: row._id,
          file: fileArgs(file),
        });
      }
      const next = body.nextPageToken ?? body.newStartPageToken;
      if (next) {
        pageToken = next;
        await ctx.runMutation(internal.googleDrive.saveChangesToken, {
          connectionId: row._id,
          changesToken: next,
        });
      }
      if (!body.nextPageToken) break;
    }
  } catch {
    // Drive out of reach: the next check starts from the same place.
  }
}
