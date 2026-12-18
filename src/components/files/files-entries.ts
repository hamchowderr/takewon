import type { Id } from "@convex/_generated/dataModel";
import { baseName, type BrandFileKey, type FileDetails } from "@takewon/automation-core";
import { File as FileIcon, FileAudio, FileImage, FileVideo, type LucideIcon } from "lucide-react";

export type FileEntry = {
  key: string;
  name: string;
  size: number;
  lastModified: number;
  kind: "video" | "audio" | "image" | "other";
  uploadId: Id<"uploads"> | null;
  details: FileDetails | null;
  platform: string | null;
  usedAs: BrandFileKey | null;
};
export type FolderEntry = { key: string; name: string };
export const USED_AS: Record<BrandFileKey, string> = {
  logo: "Your logo",
  music: "Your music",
  card: "Your card",
  intro: "Your intro",
  outro: "Your outro",
};
// The top of the team's own folder. Many teams can share one toolkit's bucket, so the
// bucket's name means nothing to a team; its files are simply "your files".
export const TOP_NAME = "Your files";

export type Listing = {
  bucket: string;
  folders: FolderEntry[];
  files: FileEntry[];
  next: string | null;
};
export type SortBy = "name" | "size" | "changed";

// Marks a drag that started on a row here, as opposed to files dragged in from the computer.
export const ROW_DRAG = "application/x-takewon-files";
export const KIND_ICONS: Record<FileEntry["kind"], LucideIcon> = {
  video: FileVideo,
  audio: FileAudio,
  image: FileImage,
  other: FileIcon,
};
export const KIND_NAMES: Record<FileEntry["kind"], string> = {
  video: "Video",
  audio: "Audio",
  image: "Image",
  other: "File",
};
export const changedAt = new Intl.DateTimeFormat(undefined, {
  dateStyle: "medium",
  timeStyle: "short",
});

/** Skips the uploads query until the team is known to have storage. */
export function connectedArgs(storage: unknown, organizationId: string) {
  return storage ? { organizationId } : "skip";
}

/** The folder's rows that match the search, folders first, in the order asked for. */
export function sortRows(
  listing: Listing | null,
  search: string,
  sort: { by: SortBy; down: boolean },
): { folders: FolderEntry[]; files: FileEntry[] } {
  if (!listing) return { folders: [], files: [] };
  const wanted = search.trim().toLowerCase();
  const matches = (name: string) => !wanted || name.toLowerCase().includes(wanted);
  const flip = sort.down ? -1 : 1;
  const byName = (a: { name: string }, b: { name: string }) =>
    a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" });
  const order = (a: FileEntry, b: FileEntry) =>
    sort.by === "size"
      ? a.size - b.size
      : sort.by === "changed"
        ? a.lastModified - b.lastModified
        : byName(a, b);
  return {
    folders: listing.folders
      .filter((folder) => matches(folder.name))
      .sort((a, b) => byName(a, b) * (sort.by === "name" ? flip : 1)),
    files: listing.files.filter((file) => matches(file.name)).sort((a, b) => order(a, b) * flip),
  };
}

/** One entry by its name, or several by how many. */
export const describe = (keys: string[]) =>
  keys.length === 1 ? `"${baseName(keys[0])}"` : `${keys.length} items`;

/** Said after a move or rename when some old copies could not be removed. */
export const leftBehindNote = (count: number) =>
  count > 0 ? ` ${count} of the old copies could not be removed and are still there.` : "";

/**
 * The listing with each file's details filled in from what has been read since: by its
 * upload for files that came through the app, by its key for the rest.
 */
export function withDetails(
  base: Listing | null,
  uploads: { _id: string; details: FileDetails | null }[] | undefined,
  readSince: { key: string; details: FileDetails | null }[] | undefined,
): Listing | null {
  if (!base) return null;
  const fresh = new Map(uploads?.map((upload) => [upload._id, upload.details]));
  const outside = new Map(readSince?.map((row) => [row.key, row.details]));
  const detailsOf = (file: FileEntry) =>
    (file.uploadId ? fresh.get(file.uploadId) : outside.get(file.key)) ?? null;
  return {
    ...base,
    files: base.files.map((file) => (file.details ? file : { ...file, details: detailsOf(file) })),
  };
}
