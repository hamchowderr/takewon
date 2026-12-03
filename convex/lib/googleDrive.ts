// Google Drive: what the dashboard asks Google for and reads from its Drive answers. No
// database or network here.

/** Seeing every file and folder, so picked folders can be watched for new footage. */
export const DRIVE_READ_SCOPE = "https://www.googleapis.com/auth/drive.readonly";
/** Adding files: the dashboard only writes into folders it made itself. */
export const DRIVE_FILE_SCOPE = "https://www.googleapis.com/auth/drive.file";

/** The two the dashboard cannot work without; Google lets people untick them. */
export const DRIVE_NEEDED_SCOPES = [DRIVE_READ_SCOPE, DRIVE_FILE_SCOPE];

/** What the dashboard asks Google for: who you are, reading Drive, and adding to it. */
export const GOOGLE_DRIVE_SCOPES = ["openid", "email", "profile", ...DRIVE_NEEDED_SCOPES];

/**
 * Drive sign-ins share the Google app and its return address with Google Meet. The state
 * of a Drive sign-in starts with this, so the return address knows which one it is.
 */
export const DRIVE_STATE_PREFIX = "drive.";

/** Whether Google granted everything Drive needs, by the space-separated scopes it reports. */
export function grantedDrive(scope: string | undefined): boolean {
  const granted = new Set((scope ?? "").split(/\s+/).filter(Boolean));
  return DRIVE_NEEDED_SCOPES.every((one) => granted.has(one));
}

/** One file or folder as Drive's files.list and changes.list describe it. */
export interface DriveItem {
  id?: string;
  name?: string;
  mimeType?: string;
  /** Drive sends sizes as text. Missing for Google Docs and folders. */
  size?: string;
  md5Checksum?: string;
  modifiedTime?: string;
  trashed?: boolean;
  parents?: string[];
}

/** The fields the dashboard reads about each file. */
export const DRIVE_ITEM_FIELDS = "id,name,mimeType,size,md5Checksum,modifiedTime,trashed,parents";

export const FOLDER_MIME = "application/vnd.google-apps.folder";

export type MediaKind = "video" | "audio" | "image";

/** A Drive file worth bringing in: a video, sound or picture with real contents. */
export interface PickedDriveFile {
  fileId: string;
  name: string;
  size: number;
  /** Drive's MD5 of the contents: the same file in two folders comes in once. */
  contentHash: string;
  contentType: string;
  kind: MediaKind;
  modifiedAt: number;
  parents: string[];
}

/**
 * The file to bring in, or null for anything else: folders, Google Docs (which have no
 * contents to download), trashed files, and anything that is not video, sound or picture.
 */
export function pickDriveFile(item: DriveItem): PickedDriveFile | null {
  if (!item.id || !item.name || item.trashed) return null;
  const type = item.mimeType ?? "";
  if (type.startsWith("application/vnd.google-apps.")) return null;
  const kind = type.split("/")[0];
  if (kind !== "video" && kind !== "audio" && kind !== "image") return null;
  const size = Number(item.size ?? "");
  if (!Number.isFinite(size) || size <= 0) return null;
  const modified = Date.parse(item.modifiedTime ?? "");
  return {
    fileId: item.id,
    name: item.name,
    size,
    contentHash: item.md5Checksum ?? "",
    contentType: type,
    kind,
    modifiedAt: Number.isFinite(modified) ? modified : 0,
    parents: item.parents ?? [],
  };
}

/** A Drive id, and nothing else (it goes in a path or a query). */
export function isDriveId(id: string): boolean {
  return /^[A-Za-z0-9_-]{1,200}$/.test(id);
}
