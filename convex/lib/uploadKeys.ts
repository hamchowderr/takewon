// Where a new upload or import goes: its own name, in Uploads (or a folder inside it),
// with a number added when the name is taken, so a file never lands on another.

import { freeName, readableFileName } from "@takewon/automation-core";
import type { QueryCtx } from "../_generated/server";

// The most keys with the same start looked at. Past it, the time is added instead.
const LOOK_AT = 500;

/** The keys already used under `start` by the team's uploads and files seen in Files. */
async function keysStarting(
  ctx: Pick<QueryCtx, "db">,
  organizationId: string,
  start: string,
): Promise<Set<string>> {
  const uploads = await ctx.db
    .query("uploads")
    .withIndex("by_organization_and_key", (q) =>
      q.eq("organizationId", organizationId).gte("key", start).lt("key", `${start}\uffff`),
    )
    .take(LOOK_AT);
  const seen = await ctx.db
    .query("bucketFiles")
    .withIndex("by_organization_and_key", (q) =>
      q.eq("organizationId", organizationId).gte("key", start).lt("key", `${start}\uffff`),
    )
    .take(LOOK_AT);
  return new Set([...uploads, ...seen].map((row) => row.key));
}

/**
 * A free key for a file called `fileName` in `folder` ("Uploads/Zoom/"), such as
 * "Uploads/Zoom/Weekly call.mp4", or "Uploads/Zoom/Weekly call (2).mp4" when taken.
 */
export async function freeUploadKey(
  ctx: Pick<QueryCtx, "db">,
  organizationId: string,
  folder: string,
  fileName: string,
): Promise<string> {
  const wanted = readableFileName(fileName);
  const dot = wanted.lastIndexOf(".");
  const stem = dot > 0 ? wanted.slice(0, dot) : wanted;
  const taken = await keysStarting(ctx, organizationId, `${folder}${stem}`);
  return `${folder}${freeName(wanted, (candidate) => taken.has(`${folder}${candidate}`))}`;
}
