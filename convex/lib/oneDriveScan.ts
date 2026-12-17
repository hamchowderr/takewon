// What a scan of a whole OneDrive finds: the folders with videos, sounds or pictures right
// in them, and how many of those are new to the Library. No database or network here.

import { joinPath, type OneDriveItem, type PickedOneDriveFile, pickOneDriveFile } from "./oneDrive";

/** How many folders a scan lists, the fullest first. */
const MAX_SCAN_FOLDERS = 300;

export interface OneDriveMediaFolder {
  folderId: string;
  path: string;
  name: string;
  /** Videos, sounds and pictures right in this folder. */
  files: number;
  /** Of those, how many are not in the Library yet. */
  fresh: number;
  watched: boolean;
}

type FolderSeen = { name: string; parentId?: string; root: boolean };

/** What a scan has counted so far, page by page. */
export type ScanTally = {
  folders: Map<string, FolderSeen>;
  counts: Map<string, { files: number; fresh: number }>;
};

export function newTally(): ScanTally {
  return { folders: new Map(), counts: new Map() };
}

/**
 * Whether a file is in the Library already: the same file, or the very same contents
 * from another folder or teammate. `files` holds "itemId:contentHash" of each.
 */
export function libraryCheck(done: { files: string[]; hashes: string[] }) {
  const files = new Set(done.files);
  const hashes = new Set(done.hashes);
  return (file: PickedOneDriveFile) =>
    files.has(`${file.itemId}:${file.contentHash}`) ||
    (file.contentHash !== "" && hashes.has(file.contentHash));
}

/** Counts one page of a listing: the folders it names and the media files in each. */
export function tallyItems(
  tally: ScanTally,
  items: OneDriveItem[],
  inLibrary: (file: PickedOneDriveFile) => boolean,
) {
  for (const item of items) {
    if (item.id && item.folder && !item.deleted && !item.package) {
      tally.folders.set(item.id, {
        name: item.name ?? "",
        parentId: item.parentReference?.id,
        root: Boolean(item.root),
      });
    }
    const picked = pickOneDriveFile(item);
    if (!picked) continue;
    const row = tally.counts.get(picked.folderId) ?? { files: 0, fresh: 0 };
    row.files++;
    if (!inLibrary(picked)) row.fresh++;
    tally.counts.set(picked.folderId, row);
  }
}

/**
 * Where each folder is, from the folders a listing named: Graph's change list does not
 * say where an item is, only which folder it is in, so paths are pieced together.
 */
function pathsOf(folders: Map<string, FolderSeen>) {
  const known = new Map<string, string>();
  const pathOf = (id: string, depth = 0): string => {
    const have = known.get(id);
    if (have !== undefined) return have;
    const folder = folders.get(id);
    if (!folder || folder.root || !folder.parentId || depth > 64) return "/";
    const path = joinPath(pathOf(folder.parentId, depth + 1), folder.name);
    known.set(id, path);
    return path;
  };
  return pathOf;
}

/** The folders that hold media, the fullest first, with the watched ones marked. */
export function mediaFolders(tally: ScanTally, watchedIds: string[]): OneDriveMediaFolder[] {
  const pathOf = pathsOf(tally.folders);
  const watched = new Set(watchedIds);
  const listed = [...tally.counts].map(([folderId, count]) => {
    const path = pathOf(folderId);
    return {
      folderId,
      path,
      name: path === "/" ? "OneDrive" : path.slice(path.lastIndexOf("/") + 1),
      ...count,
      watched: watched.has(folderId),
    };
  });
  return listed
    .sort((a, b) => b.files - a.files || a.path.localeCompare(b.path))
    .slice(0, MAX_SCAN_FOLDERS);
}
