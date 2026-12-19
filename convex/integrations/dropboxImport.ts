import { ConvexError, v } from "convex/values";
import { internal } from "../_generated/api";
import { action, internalMutation, internalQuery } from "../_generated/server";
import { startCloudImport } from "../lib/cloudImport";
import {
  type DropboxPastFile,
  MAX_BRING,
  type Mine,
  type StartOutcome,
  fileAddress,
  fileValidator,
  filesIn,
} from "../lib/dropboxApi";

/**
 * Starts bringing one file in: records an upload that is on its way, and has the toolkit
 * stream the file from Dropbox into the team's folder. A file already in (the same file,
 * or the very same contents from another folder or teammate) is left alone; one that
 * failed is tried again; a changed file comes in as a new upload.
 */
export const startImport = internalMutation({
  args: { connectionId: v.id("dropboxConnections"), file: fileValidator },
  handler: async (ctx, args): Promise<StartOutcome> => {
    const connection = await ctx.db.get(args.connectionId);
    if (!connection) return "gone";
    const { organizationId } = connection;
    const { file } = args;
    const before = (
      await ctx.db
        .query("dropboxImports")
        .withIndex("by_file", (q) =>
          q.eq("organizationId", organizationId).eq("fileId", file.fileId),
        )
        .order("desc")
        .take(10)
    ).find((one) => one.contentHash === file.contentHash);
    if (before && before.status !== "failed") return "already";
    return await startCloudImport(ctx, {
      table: "dropboxImports",
      before,
      fields: {
        organizationId,
        connectionId: connection._id,
        fileId: file.fileId,
        path: file.path,
        name: file.name,
        contentHash: file.contentHash,
        size: file.size,
        modifiedAt: file.modifiedAt,
      },
      contentType: file.contentType,
      fileUrl: fileAddress(file.fileId),
      createdBy: connection.userId,
    });
  },
});

export const importForJob = internalQuery({
  args: { dropboxImportId: v.id("dropboxImports") },
  handler: async (ctx, args) => {
    const found = await ctx.db.get(args.dropboxImportId);
    if (!found) return null;
    return { found, row: await ctx.db.get(found.connectionId) };
  },
});

// Files already in watched folders, by hand.

export const brought = internalQuery({
  args: { organizationId: v.string() },
  handler: async (ctx, args) => {
    const imports = await ctx.db
      .query("dropboxImports")
      .withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId))
      .order("desc")
      .take(2000);
    const live = imports.filter((one) => one.status !== "failed");
    return {
      files: live.map((one) => `${one.fileId}:${one.contentHash}`),
      hashes: live.map((one) => one.contentHash).filter(Boolean),
    };
  },
});

/** What is already in the caller's watched folders, saying which files are in Uploads. */
export const pastFiles = action({
  args: { organizationId: v.string(), folderId: v.optional(v.id("dropboxFolders")) },
  handler: async (ctx, args): Promise<DropboxPastFile[]> => {
    const found: Mine = await ctx.runQuery(internal.integrations.dropboxLink.mine, {
      organizationId: args.organizationId,
    });
    const done = await ctx.runQuery(internal.integrations.dropboxImport.brought, {
      organizationId: args.organizationId,
    });
    const files = new Set(done.files);
    const hashes = new Set(done.hashes);
    return (await filesIn(ctx, found, args.folderId)).map((one) => ({
      fileId: one.fileId,
      name: one.name,
      path: one.path,
      folder: one.folder,
      kind: one.kind,
      size: one.size,
      modifiedAt: one.modifiedAt,
      brought:
        files.has(`${one.fileId}:${one.contentHash}`) ||
        (one.contentHash !== "" && hashes.has(one.contentHash)),
    }));
  },
});

/** Brings over the ticked files, looked up again in Dropbox rather than taken on trust. */
export const bringOver = action({
  args: { organizationId: v.string(), fileIds: v.array(v.string()) },
  handler: async (ctx, args): Promise<{ started: number; skipped: number }> => {
    if (args.fileIds.length > MAX_BRING) {
      throw new ConvexError({
        code: "too_many",
        message: `Bring over up to ${MAX_BRING} files at a time.`,
      });
    }
    const found: Mine = await ctx.runQuery(internal.integrations.dropboxLink.mine, {
      organizationId: args.organizationId,
    });
    const wanted = new Set(args.fileIds);
    const files = (await filesIn(ctx, found)).filter((one) => wanted.has(one.fileId));
    let started = 0;
    for (const one of files) {
      const { folder, ...file } = one;
      void folder; // Only used to show the file under its folder in Settings.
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
    return { started, skipped: args.fileIds.length - started };
  },
});
