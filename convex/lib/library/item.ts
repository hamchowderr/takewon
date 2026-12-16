import type { QueryCtx } from "../../_generated/server";
import { captionFileFormat } from "@takewon/automation-core";
import type { Doc, Id } from "../../_generated/dataModel";
import { requireMember } from "../authz";
import { inReviewOf, briefOf } from "../library";

import { clientsOf, summaryOf, linkSourceOf, videoCaptioned } from "../libraryItems";
import { usableAsBroll } from "../broll";

export async function libraryItemView(ctx: QueryCtx, args: { itemId: Id<"libraryItems"> }) {
  const item = await ctx.db.get(args.itemId);
  if (!item) return null;
  await requireMember(ctx, item.organizationId);
  const parent = item.parentId ? await ctx.db.get(item.parentId) : null;
  const children = await ctx.db
    .query("libraryItems")
    .withIndex("by_parent", (q) => q.eq("parentId", item._id))
    .take(200);
  const pieces = await ctx.db
    .query("transcriptPieces")
    .withIndex("by_item_and_start", (q) => q.eq("itemId", item._id))
    .take(2000);
  const byId = new Map<string, Doc<"libraryItems">>(parent ? [[parent._id, parent]] : []);
  byId.set(item._id, item);
  const captionFormat = captionFileFormat(item.key ?? item.url ?? "");
  const captionsFor = captionFormat ? await videoCaptioned(ctx, item, parent) : null;
  const clients = await clientsOf(ctx, item.organizationId);
  // An upload's storyboard is drafted once its transcript is in; this says whether it is.
  const drafted =
    item.source === "upload" &&
    (await ctx.db
      .query("storyboards")
      .withIndex("by_library_item", (q) => q.eq("libraryItemId", item._id))
      .first()) !== null;
  const upload = item.uploadId ? await ctx.db.get(item.uploadId) : null;
  return {
    ...summaryOf(
      item,
      byId,
      new Map([[item._id as string, children.length]]),
      clients,
      await inReviewOf(ctx, item.organizationId),
    ),
    details: item.details ?? null,
    // Its own brief, and, when it has none, the one it follows from the file it was made from.
    brief: item.brief ?? "",
    briefFrom:
      !item.brief?.trim() && parent && (await briefOf(ctx, parent._id))
        ? { _id: parent._id, shortId: parent.shortId, title: parent.title }
        : null,
    storyboardDrafted: drafted,
    // Where it is in the team's storage, for deleting it from there; null for a link.
    key: item.key ?? null,
    // The page a video brought in from a link came from (older files keep it on the upload).
    ...linkSourceOf(item.sourceUrl ?? upload?.sourceUrl),
    // The upload it came in as: its link, its look, and who shared it.
    upload: upload
      ? {
          _id: upload._id,
          fileName: upload.fileName,
          size: upload.size,
          sharedBy: upload.sharedBy ?? null,
        }
      : null,
    runId: item.runId ?? null,
    // Part of a carousel: its slides, PDF and zip are shown together (carousels.forItem).
    inCarousel: item.carousel !== undefined,
    automationId: item.runId ? ((await ctx.db.get(item.runId))?.automationId ?? null) : null,
    transcriptError: item.transcript?.status === "failed" ? (item.transcript.error ?? null) : null,
    // For a video: whether it is used as B-Roll, by hand or by how it looks.
    broll:
      item.kind === "video"
        ? {
            use: item.broll ?? ("auto" as const),
            looked: item.look?.status ?? null,
            looksLike: item.look?.brollLike ?? null,
            usable: usableAsBroll(item),
          }
        : null,
    children: children
      .sort((a, b) => a._creationTime - b._creationTime)
      .map((child) => summaryOf(child, byId, new Map(), clients)),
    pieces: pieces.map((piece) => ({
      start: piece.start,
      end: piece.end,
      text: piece.text,
      ...(piece.words ? { words: piece.words } : {}),
    })),
    captionFormat,
    captionsFor: captionsFor
      ? { _id: captionsFor._id, shortId: captionsFor.shortId, title: captionsFor.title }
      : null,
  };
}
