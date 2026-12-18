import type { ActionCtx } from "../../_generated/server";
// The Files page: everything in the team's folder of the bucket, read as folders and files.
// Keys here are written from inside the team's folder (see lib/bucket.ts), so "" is the
// top of the team's storage and no team can name another team's files.
//
// A bucket has no folders and no rename. A folder is every key that starts with its
// prefix, an empty folder is a zero-byte object whose key ends in a slash, and a rename or
// move is a copy to the new key followed by deleting the old one. Whatever pointed at the
// old key (an upload record, a step's outputs, a watched folder) is moved along between
// the copy and the delete, so a pointer never names a file that is not there.

import { baseName, fileFamily, type BrandFileKey } from "@takewon/automation-core";
import { type Infer } from "convex/values";
import { internal } from "../../_generated/api";
import { backgroundPool } from "../pools";
import type { Doc, Id } from "../../_generated/dataModel";
import { listFolder } from "../bucket";
import { KEPT_FILES, bucketOf, fail, listingValidator } from "../teamFiles";

export async function listFiles(
  ctx: ActionCtx,
  args: { organizationId: string; prefix: string; token?: string },
): Promise<Infer<typeof listingValidator>> {
  const config = await bucketOf(ctx, args.organizationId);
  let page;
  try {
    page = await listFolder(config, args.prefix, args.token);
  } catch {
    throw fail(
      "storage",
      "Your files could not be read. Check the toolkit connection in Settings.",
    );
  }
  // The empty object that marks a folder is the folder itself, not a file inside it.
  const objects = page.objects.filter((object) => object.key !== args.prefix);
  const toRead = objects
    .filter((object) => object.size > 0 && fileFamily(object.key) !== "other")
    .map(({ key, etag }) => ({ key, etag }));
  // The three lookups do not depend on each other, so they run side by side. A file that
  // came through this app is skipped by claimOutside, which checks uploads itself.
  const [known, outside, platforms]: [
    Record<
      string,
      {
        uploadId: Id<"uploads">;
        details: Doc<"uploads">["details"] | null;
        usedAs: BrandFileKey | null;
      }
    >,
    {
      details: Record<string, Doc<"uploads">["details"]>;
      fresh: { key: string; etag: string }[];
    },
    Record<string, string>,
  ] = await Promise.all([
    ctx.runQuery(internal.library.fileRecords.uploadsAt, {
      organizationId: args.organizationId,
      keys: objects.map((object) => object.key),
    }),
    // A file that did not come through this app has not been read yet. Hand back what an
    // earlier visit read, and have the toolkit read the rest; they show up as they finish.
    ctx.runMutation(internal.library.filesOutside.claimOutside, {
      organizationId: args.organizationId,
      files: toRead,
    }),
    ctx.runQuery(internal.library.fileRecords.platformsAt, {
      organizationId: args.organizationId,
      keys: objects.filter((object) => fileFamily(object.key) === "video").map((o) => o.key),
    }),
  ]);
  if (outside.fresh.length > 0) {
    await backgroundPool.enqueueActionBatch(
      ctx,
      internal.library.files.readOutside,
      outside.fresh.map((file) => ({ organizationId: args.organizationId, ...file })),
    );
  }
  const listing = {
    bucket: config.bucket,
    folders: page.folders.map((key) => ({ key, name: baseName(key) })),
    files: objects.map((object) => ({
      key: object.key,
      name: baseName(object.key),
      size: object.size,
      lastModified: object.lastModified,
      kind: fileFamily(object.key),
      uploadId: known[object.key]?.uploadId ?? null,
      details: known[object.key]?.details ?? outside.details[object.key] ?? null,
      platform: platforms[object.key] ?? null,
      usedAs: known[object.key]?.usedAs ?? null,
    })),
    next: page.next,
  };
  // The first page is kept, so the next visit shows it at once (savedListing).
  if (!args.token) {
    await ctx.runMutation(internal.library.filesOutside.keepListing, {
      organizationId: args.organizationId,
      prefix: args.prefix,
      folders: listing.folders,
      files: listing.files.slice(0, KEPT_FILES).map(({ details: _details, ...file }) => file),
      next: listing.next,
    });
  }
  return listing;
}
