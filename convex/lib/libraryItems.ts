import { titleFromFileName, withinLength } from "@takewon/automation-core";
import { thumbnailOfLabel } from "@takewon/step-catalog";
import { ConvexError } from "convex/values";
import { internal } from "../_generated/api";
import { siteForLink } from "./cookiesTxt";
import type { Doc, Id } from "../_generated/dataModel";
import { type ActionCtx, type QueryCtx } from "../_generated/server";
import { requireMember } from "./authz";
import { type Bucket, bucketForFile, presignMany, type StoredOn } from "./bucket";
import { carouselPartsOf } from "./carousel";
import { finishedFiles } from "./exports";
import {
  addLibraryItem,
  fromOf,
  kindOfMadeFile,
  type LibraryFrom,
  startingItemOf,
} from "./library";
import { startingFiles } from "./chain";
import { outputNamesOf, outputPlatformsOf } from "./outputs";
import { teamEnabledWithTrigger, triggersOfKind } from "./triggers";

// Links the library plays and shows files from: long enough for a working session.
export const PREVIEW_LINK_SECONDS = 6 * 60 * 60;

// The longest a signed link may live, so a queued transcription can still fetch its file.
export const READ_LINK_SECONDS = 7 * 24 * 60 * 60;

export const MAX_AT_ONCE = 25;

export const LIST_LIMIT = 500;

export const FILL_UPLOADS = 500;

export const FILL_RUNS = 200;

export const MOMENTS_PER_FILE = 3;

// The most words kept in one row for the steps (a Convex list holds 8,192): about an hour
// of talk. A longer file still gets its transcript; a step on it transcribes it itself.
export const MAX_KEPT_WORDS = 8000;

export function fail(code: string, message: string): never {
  throw new ConvexError({ code, message });
}

const THUMBNAIL_STEP = "image-thumbnail";

type Summary = {
  _id: Id<"libraryItems">;
  _creationTime: number;
  shortId: string;
  kind: Doc<"libraryItems">["kind"];
  source: Doc<"libraryItems">["source"];
  title: string;
  tags: string[];
  rating: number | null;
  duration: number | null;
  automationName: string | null;
  // The platform a clip was made for, such as "TikTok".
  platform: string | null;
  // For a thumbnail: the platform it is sized for and which version it is.
  thumbnail: { platform: string; version: number } | null;
  parent: { _id: Id<"libraryItems">; shortId: string; title: string } | null;
  client: { _id: Id<"clients">; name: string } | null;
  made: number;
  searchable: "no" | "working" | "ready" | "failed";
  /** Why its transcript did not work, when it did not. */
  transcriptError: string | null;
  /** When its transcript was started, while it is being made. */
  transcriptSince: number | null;
  /**
   * Set when the file is still on the storage the team used before it switched servers:
   * "hosted" (Takewon's, still read from there) or "earlier" (out of reach).
   */
  storedElsewhere: "hosted" | "earlier" | null;
  /** Where an uploaded file came from; null for one an automation made. */
  from: LibraryFrom | null;
  /** The site a video brought in from a link came from ("youtube.com"), when known. */
  fromSite: string | null;
  inReview: boolean;
};

/** The page a file was brought in from and its site, for a file that came from a link. */
export function linkSourceOf(sourceUrl: string | undefined) {
  return {
    sourceUrl: sourceUrl ?? null,
    fromSite: sourceUrl ? siteForLink(sourceUrl) : null,
  };
}

/** A library file as the page lists it. `byId` resolves its parent without another read. */
export function summaryOf(
  item: Doc<"libraryItems">,
  byId: Map<string, Doc<"libraryItems">>,
  made: Map<string, number>,
  clients: Map<string, Doc<"clients">>,
  inReview: (item: Doc<"libraryItems">) => boolean = () => false,
): Summary {
  const client = item.clientId ? clients.get(item.clientId) : undefined;
  const parent = item.parentId ? byId.get(item.parentId) : undefined;
  return {
    _id: item._id,
    _creationTime: item._creationTime,
    shortId: item.shortId,
    kind: item.kind,
    source: item.source,
    title: item.title,
    tags: item.tags,
    rating: item.rating ?? null,
    duration: item.details?.duration ?? null,
    automationName: item.automationName ?? null,
    platform: item.platform ?? null,
    thumbnail: item.thumbnail ?? null,
    parent: parent ? { _id: parent._id, shortId: parent.shortId, title: parent.title } : null,
    client: client ? { _id: client._id, name: client.name } : null,
    made: made.get(item._id) ?? 0,
    searchable: item.transcript?.status ?? "no",
    transcriptError: item.transcript?.status === "failed" ? (item.transcript.error ?? null) : null,
    transcriptSince: item.transcript?.status === "working" ? item.transcript.at : null,
    storedElsewhere: item.storedOn ? (item.storedOn.hosted ? "hosted" : "earlier") : null,
    from: fromOf(item),
    fromSite: item.sourceUrl ? siteForLink(item.sourceUrl) : null,
    inReview: inReview(item),
  };
}

/** The team's clients by ID, for naming the client each file is for. */
export async function clientsOf(ctx: QueryCtx, organizationId: string) {
  const clients = await ctx.db
    .query("clients")
    .withIndex("by_organization", (q) => q.eq("organizationId", organizationId))
    .take(500);
  return new Map(clients.map((client) => [client._id as string, client]));
}

export async function loadItem(ctx: QueryCtx, itemId: Id<"libraryItems">) {
  const item = await ctx.db.get(itemId);
  if (!item) fail("not_found", "That file is no longer in the library.");
  const member = await requireMember(ctx, item.organizationId);
  return { item, ...member };
}

export async function fileRunsOf(ctx: QueryCtx, item: Doc<"libraryItems">) {
  // Only a file brought in has runs on it; a file an automation made shows what made it.
  const uploadId = item.uploadId;
  if (!uploadId || item.runId) return null;
  const runs = await ctx.db
    .query("runs")
    .withIndex("by_upload", (q) => q.eq("uploadId", uploadId))
    .order("desc")
    .take(50);
  const shown = runs.filter((run) => !run.test && run.organizationId === item.organizationId);
  const upload = await ctx.db.get(uploadId);
  // Automations set to ask first that fit this file and have not run on it yet: each is
  // one press away. One that already ran shows in the list instead.
  const ran = new Set<string>(shown.map((run) => run.automationId));
  const family = (upload?.contentType ?? "").split("/")[0];
  const asking = upload
    ? (await teamEnabledWithTrigger(ctx, item.organizationId, "upload")).filter(
        (automation) =>
          !ran.has(automation._id) &&
          triggersOfKind(automation, "upload").some(
            ({ trigger }) =>
              trigger.ask === true &&
              (trigger.fileType === "any" || trigger.fileType === family) &&
              withinLength(trigger, upload.details),
          ),
      )
    : [];
  const done = await Promise.all(
    shown.map(async (run) => {
      const made = await ctx.db
        .query("libraryItems")
        .withIndex("by_run", (q) => q.eq("runId", run._id))
        .take(100);
      return {
        _id: run._id,
        automationId: run.automationId,
        automationName: run.automationName,
        status: run.status,
        // By itself (the upload, a follow-on, another automation) or by someone's press.
        byHand: run.startedBy !== null && run.triggerKind === "manual",
        followed: run.parentRunId !== undefined,
        startedAt: run._creationTime,
        finishedAt: run.finishedAt,
        made: made.length,
      };
    }),
  );
  return {
    itemId: item._id,
    runs: done,
    suggested: asking
      .map((automation) => ({ _id: automation._id, name: automation.name }))
      .sort((a, b) => a.name.localeCompare(b.name)),
  };
}

/**
 * The video a caption file goes with: the video its run made under the same name, else the
 * only video that run made, else the video it was made from.
 */
export async function videoCaptioned(
  ctx: QueryCtx,
  item: Doc<"libraryItems">,
  parent: Doc<"libraryItems"> | null,
): Promise<Doc<"libraryItems"> | null> {
  if (item.runId) {
    const madeTogether = (
      await ctx.db
        .query("libraryItems")
        .withIndex("by_run", (q) => q.eq("runId", item.runId))
        .take(100)
    ).filter((other) => other.kind === "video");
    const sameName = madeTogether.find((video) => video.title === item.title);
    if (sameName) return sameName;
    if (madeTogether.length === 1) return madeTogether[0]!;
  }
  return parent?.kind === "video" ? parent : null;
}

/**
 * Adds a finished run's last files to the library, each made from the file the run
 * started from. `kept` gives the key a file was copied to in the team's folder, by link.
 */
export async function addRunFiles(
  ctx: Parameters<typeof addLibraryItem>[0],
  run: Doc<"runs">,
  kept: Map<string, string>,
) {
  const partly = run.status === "failed" && run.partly === true;
  if ((run.status !== "done" && !partly) || run.test) return;
  // What this run already put in the library: a partly done run that was picked up and
  // finished adds only the files it made since.
  const already = await ctx.db
    .query("libraryItems")
    .withIndex("by_run", (q) => q.eq("runId", run._id))
    .take(200);
  const added = new Set(already.flatMap((item) => [item.key, item.url]).filter(Boolean));
  const steps = await ctx.db
    .query("runSteps")
    .withIndex("by_run", (q) => q.eq("runId", run._id))
    .take(200);
  const names = outputNamesOf(run, steps);
  const platforms = outputPlatformsOf(run, steps);
  const thumbnails = thumbnailsOf(run, steps);
  const parentId = await startingItemOf(ctx, run);
  const parent = parentId ? await ctx.db.get(parentId) : null;
  // A file the run handed straight back (an approval of the upload) is not a new file.
  const started = new Set(startingFiles(run.trigger));
  const clientId = run.clientId ?? parent?.clientId;
  const carousels = await carouselPartsOf(ctx, steps);
  for (const link of finishedFiles(run, steps)) {
    if (started.has(link)) continue;
    const key = kept.get(link);
    if (run.keptLinks?.includes(link) || added.has(key ?? link)) continue;
    if (key && (key === parent?.key || (await itemAtKey(ctx, run.organizationId, key)))) continue;
    const name = names[link] ?? fileNameOf(link);
    await addLibraryItem(ctx, {
      organizationId: run.organizationId,
      kind: kindOfMadeFile(name, link),
      source: "automation",
      title: titleFromFileName(name),
      ...(key ? { key } : { url: link }),
      runId: run._id,
      automationName: run.automationName,
      ...(platforms[link] ? { platform: platforms[link] } : {}),
      ...(thumbnails.has(link) ? { thumbnail: thumbnails.get(link) } : {}),
      ...(parentId ? { parentId } : {}),
      ...(clientId ? { clientId } : {}),
      ...(carousels.has(link) ? { carousel: carousels.get(link)! } : {}),
      createdBy: null,
    });
  }
}

/**
 * The thumbnails among a run's files, by link: the platform each is sized for and its
 * version, read from the codes the Make Thumbnails step gave its files.
 */
export function thumbnailsOf(
  run: { nodes: unknown[] },
  steps: { nodeId: string; labels?: { url: string; label: string }[] }[],
): Map<string, { platform: string; version: number }> {
  const thumbnailNodes = new Set(
    (run.nodes as { id: string; stepId?: string }[])
      .filter((node) => node.stepId === THUMBNAIL_STEP)
      .map((node) => node.id),
  );
  const found = new Map<string, { platform: string; version: number }>();
  for (const step of steps) {
    if (!thumbnailNodes.has(step.nodeId)) continue;
    for (const { url, label } of step.labels ?? []) {
      const thumbnail = thumbnailOfLabel(label);
      if (thumbnail && !found.has(url)) found.set(url, thumbnail);
    }
  }
  return found;
}

async function itemAtKey(ctx: QueryCtx, organizationId: string, key: string) {
  return await ctx.db
    .query("libraryItems")
    .withIndex("by_organization_and_key", (q) =>
      q.eq("organizationId", organizationId).eq("key", key),
    )
    .first();
}

function fileNameOf(link: string): string {
  try {
    return decodeURIComponent(new URL(link).pathname.split("/").pop() ?? "") || "File";
  } catch {
    return "File";
  }
}

export async function linksFor(
  ctx: ActionCtx,
  organizationId: string,
  itemIds: Id<"libraryItems">[],
  seconds: number,
): Promise<{ itemId: Id<"libraryItems">; url: string }[]> {
  const targets: {
    itemId: Id<"libraryItems">;
    key: string | null;
    url: string | null;
    storedOn?: StoredOn;
  }[] = await ctx.runQuery(internal.libraryJobs.locate, { organizationId, itemIds });
  const needsSigning = targets.some((target) => target.key !== null);
  const connection = needsSigning
    ? await ctx.runQuery(internal.storage.load, { organizationId })
    : null;
  const links: { itemId: Id<"libraryItems">; url: string }[] = [];
  // Files on the same storage are signed together, in one request to the toolkit.
  const groups = new Map<
    string,
    { bucket: Bucket; items: { itemId: Id<"libraryItems">; key: string }[] }
  >();
  for (const target of targets) {
    if (target.key === null) {
      if (target.url) links.push({ itemId: target.itemId, url: target.url });
      continue;
    }
    if (!connection) continue;
    const on = target.storedOn ? JSON.stringify(target.storedOn) : "";
    let group = groups.get(on);
    if (!group) {
      try {
        group = { bucket: await bucketForFile(connection, target), items: [] };
      } catch {
        continue;
      }
      groups.set(on, group);
    }
    group.items.push({ itemId: target.itemId, key: target.key });
  }
  for (const { bucket, items } of groups.values()) {
    try {
      const urls = await presignMany(
        bucket,
        items.map((item) => item.key),
        seconds,
      );
      items.forEach((item, index) => links.push({ itemId: item.itemId, url: urls[index] }));
    } catch {
      // The toolkit could not sign: these files show without a preview.
    }
  }
  return links;
}
