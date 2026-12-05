// OneDrive: what the dashboard reads from a OneDrive listing and which files it brings in.
// No database or network here.

import { type MediaKind, mediaOf } from "./dropbox";

/** One file or folder in OneDrive, as Microsoft Graph lists it. */
export interface OneDriveItem {
  id?: string;
  name?: string;
  size?: number;
  lastModifiedDateTime?: string;
  file?: { mimeType?: string; hashes?: { quickXorHash?: string; sha1Hash?: string } };
  folder?: { childCount?: number };
  // Set on the top of the OneDrive.
  root?: unknown;
  deleted?: unknown;
  // OneNote notebooks and similar look like folders but are not.
  package?: unknown;
  parentReference?: { id?: string; path?: string; driveId?: string };
  "@microsoft.graph.downloadUrl"?: string;
}

export interface PickedOneDriveFile {
  itemId: string;
  // The folder the file is right in, and its path ("/Raw footage/Day 1"; "/" at the top).
  folderId: string;
  path: string;
  name: string;
  size: number;
  // Microsoft's hash of the file's contents: the same file in two folders comes in once.
  contentHash: string;
  contentType: string;
  kind: MediaKind;
  modifiedAt: number;
}

/**
 * Where a folder is, from Graph's parentReference.path: "/drive/root:/Raw footage" gives
 * "/Raw footage", and "/drive/root:" (the top) gives "/". Graph sends the path escaped.
 */
export function folderPathOf(parentPath: string | undefined): string {
  const at = (parentPath ?? "").indexOf("root:");
  if (at < 0) return "/";
  let rest = (parentPath ?? "").slice(at + "root:".length);
  try {
    rest = decodeURIComponent(rest);
  } catch {
    // A path that is not escaped is used as it is.
  }
  return rest ? (rest.startsWith("/") ? rest : `/${rest}`) : "/";
}

/** "/Raw footage" and "clip.mp4" give "/Raw footage/clip.mp4"; at the top, "/clip.mp4". */
export function joinPath(folder: string, name: string): string {
  return folder === "/" ? `/${name}` : `${folder}/${name}`;
}

/**
 * A OneDrive file worth bringing in: a whole video, sound or picture with something in
 * it. Null for folders, deleted files, and other kinds of files (documents, notebooks),
 * which stay in OneDrive.
 */
export function pickOneDriveFile(item: OneDriveItem): PickedOneDriveFile | null {
  if (!item.id || !item.name || !item.file || item.folder || item.deleted || item.package) {
    return null;
  }
  if (!(item.size && item.size > 0) || item.name.startsWith(".")) return null;
  const media = mediaOf(item.name);
  const folderId = item.parentReference?.id;
  if (!media || !folderId) return null;
  const folder = folderPathOf(item.parentReference?.path);
  const modified = Date.parse(item.lastModifiedDateTime ?? "");
  return {
    itemId: item.id,
    folderId,
    path: joinPath(folder, item.name),
    name: item.name,
    size: item.size,
    contentHash: item.file.hashes?.quickXorHash ?? item.file.hashes?.sha1Hash ?? "",
    contentType: media.contentType,
    kind: media.kind,
    modifiedAt: Number.isFinite(modified) ? modified : 0,
  };
}
