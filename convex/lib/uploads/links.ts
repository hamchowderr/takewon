import { readUploadRef } from "@takewon/automation-core";
import { ConvexError, v, type ObjectType } from "convex/values";
import { internal } from "../../_generated/api";
import type { Doc } from "../../_generated/dataModel";
import { type ActionCtx } from "../../_generated/server";
import { bucketForFile, presign, presignMany, type Bucket } from "../bucket";
import { READ_LINK_SECONDS, PREVIEW_LINK_SECONDS, MAX_PREVIEW_LINKS, NO_STORAGE } from "./send";

export class UploadLinkError extends Error {}

/**
 * Swaps every "upload:<id>" pointer inside a job's input for a fresh link the toolkit can
 * fetch. Settings keep the pointer, because a signed link stops working after a week.
 */
export async function withUploadLinks(
  ctx: ActionCtx,
  organizationId: string,
  input: unknown,
): Promise<unknown> {
  const ids = new Set<string>();
  const find = (value: unknown) => {
    const id = readUploadRef(value);
    if (id) ids.add(id);
    else if (Array.isArray(value)) value.forEach(find);
    else if (value && typeof value === "object") Object.values(value).forEach(find);
  };
  find(input);
  if (ids.size === 0) return input;

  const storage = await ctx.runQuery(internal.library.storage.load, { organizationId });
  if (!storage) throw new UploadLinkError(NO_STORAGE);
  const links = new Map<string, string>();
  for (const uploadId of ids) {
    const upload = await ctx.runQuery(internal.library.storage.uploadForTeam, {
      uploadId,
      organizationId,
    });
    if (!upload) {
      throw new UploadLinkError("A file this step uses is no longer in your uploads.");
    }
    links.set(
      uploadId,
      await presign(await bucketForFile(storage, upload), "GET", upload.key, READ_LINK_SECONDS),
    );
  }
  const swap = (value: unknown): unknown => {
    const id = readUploadRef(value);
    if (id) return links.get(id);
    if (Array.isArray(value)) return value.map(swap);
    if (value && typeof value === "object") {
      return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, swap(item)]));
    }
    return value;
  };
  return swap(input);
}

export const previewLinksArgs = { organizationId: v.string(), uploadIds: v.array(v.id("uploads")) };

export async function previewLinksFor(
  ctx: ActionCtx,
  args: ObjectType<typeof previewLinksArgs>,
): Promise<{ uploadId: Doc<"uploads">["_id"]; url: string }[]> {
  if (args.uploadIds.length > MAX_PREVIEW_LINKS) {
    throw new ConvexError({
      code: "too_many",
      message: `Ask for up to ${MAX_PREVIEW_LINKS} previews at a time.`,
    });
  }
  const targets = await ctx.runQuery(internal.library.storage.previewTargets, args);
  if (targets.length === 0) return [];
  const storage = await ctx.runQuery(internal.library.storage.load, {
    organizationId: args.organizationId,
  });
  if (!storage) return [];
  // Files on the same storage are signed together, in one request to the toolkit.
  const groups = new Map<string, { bucket: Bucket; targets: typeof targets }>();
  for (const target of targets) {
    const on = target.storedOn ? JSON.stringify(target.storedOn) : "";
    let group = groups.get(on);
    if (!group) {
      try {
        group = { bucket: await bucketForFile(storage, target), targets: [] };
      } catch {
        // A file on a storage the team can no longer reach shows without a preview.
        continue;
      }
      groups.set(on, group);
    }
    group.targets.push(target);
  }
  const links: { uploadId: Doc<"uploads">["_id"]; url: string }[] = [];
  for (const group of groups.values()) {
    try {
      const urls = await presignMany(
        group.bucket,
        group.targets.map((target) => target.key),
        PREVIEW_LINK_SECONDS,
      );
      group.targets.forEach((target, index) =>
        links.push({ uploadId: target.uploadId, url: urls[index] }),
      );
    } catch {
      // The toolkit could not sign: these files show without a preview.
    }
  }
  return links;
}
