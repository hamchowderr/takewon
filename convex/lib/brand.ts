import { type BrandKey, brandProblem, readUploadRef } from "@takewon/automation-core";
import { ConvexError } from "convex/values";
import type { MutationCtx } from "../_generated/server";

const MAX_TRACKS = 100;

const invalid = (message: string) => new ConvexError({ code: "invalid_input", message });

/**
 * Checks a brand file (logo, card, intro, music and so on): a link that looks right, or one
 * of the team's ready uploads. A file that was already saved is let through even when its
 * upload has since been removed, so one missing file never stops the rest of the brand
 * being saved; the Brand page marks it on its own row. Only a newly picked upload that is
 * not there is refused, naming the file.
 */
export async function checkFile(
  ctx: MutationCtx,
  organizationId: string,
  key: BrandKey,
  value: string,
  options: { saved: boolean; missing: string },
): Promise<void> {
  const problem = brandProblem(key, value);
  if (problem) throw invalid(problem);
  const uploadId = readUploadRef(value);
  if (!uploadId || options.saved) return;
  const id = ctx.db.normalizeId("uploads", uploadId);
  const upload = id ? await ctx.db.get(id) : null;
  if (!upload || upload.organizationId !== organizationId || upload.status !== "ready") {
    throw new ConvexError({ code: "not_found", message: options.missing });
  }
}

export const goneMessage = (what: string) =>
  `The ${what} you picked is no longer in your uploads. Pick it again, or clear it.`;

/** A music library as it is saved: each track named once, each file checked. */
export async function checkedMusic(
  ctx: MutationCtx,
  organizationId: string,
  tracks: { name: string; file: string }[],
  /** The library as it is saved now, whose files are kept even if their uploads are gone. */
  saved: { file: string }[] = [],
): Promise<{ name: string; file: string }[]> {
  if (tracks.length > MAX_TRACKS) throw invalid(`Keep up to ${MAX_TRACKS} tracks.`);
  const music: { name: string; file: string }[] = [];
  for (const track of tracks) {
    const name = track.name.trim();
    if (!name || name.length > 60) throw invalid("Give each track a name of up to 60 letters.");
    if (music.some((other) => other.name.toLowerCase() === name.toLowerCase())) {
      throw invalid(`Two tracks are called "${name}". Give each its own name.`);
    }
    const file = track.file.trim();
    await checkFile(ctx, organizationId, "music", file, {
      saved: saved.some((other) => other.file === file),
      missing: `The file for "${name}" is no longer in your uploads. Upload it again, or remove the track.`,
    });
    music.push({ name, file });
  }
  return music;
}
