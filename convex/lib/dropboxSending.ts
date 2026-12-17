// The steps of sending one finished file up to Dropbox: whole when it is small, otherwise
// in pieces through an upload session that is finished once every piece is in.
import type { Doc } from "../_generated/dataModel";
import { type DropboxEntry, nextPiece, PIECES_PER_TURN } from "./dropbox";
import { readPiece, SendError } from "./bucketPieces";
import { content, DropboxSignInError, refused } from "./dropboxApi";

export type DropboxSendFields = {
  size?: number;
  offset?: number;
  sessionId?: string;
  status?: "sending" | "done" | "failed";
  dropboxPath?: string;
  error?: string;
};

type Patch = (fields: DropboxSendFields) => Promise<unknown>;

/** One file on its way: where it goes, where it is read from, and how big it is. */
export type DropboxUpload = {
  token: string;
  row: Doc<"dropboxConnections">;
  home: boolean;
  send: Doc<"dropboxSends">;
  link: string;
  size: number;
  commit: { path: string; mode: string; autorename: boolean; mute: boolean };
};

/** Sends a file small enough for one request, and marks it done. */
export async function uploadWhole(upload: DropboxUpload, patch: Patch): Promise<void> {
  const { token, row, home, send, link, size, commit } = upload;
  const response = await content(
    token,
    row,
    home,
    "files/upload",
    commit,
    await readPiece(link, 0, size - 1),
  );
  if (!response.ok) throw await refused(response, send.name);
  const meta = (await response.json()) as DropboxEntry;
  await patch({ status: "done", offset: size, dropboxPath: meta.path_display ?? commit.path });
}

/** Sends one piece: the first starts the upload session, the others add to it. */
async function sendPiece(
  upload: DropboxUpload,
  bytes: ArrayBuffer,
  offset: number,
  sessionId: string | undefined,
): Promise<string> {
  const { token, row, home, send } = upload;
  const response = sessionId
    ? await content(
        token,
        row,
        home,
        "files/upload_session/append_v2",
        { cursor: { session_id: sessionId, offset }, close: false },
        bytes,
      )
    : await content(token, row, home, "files/upload_session/start", { close: false }, bytes);
  if (!response.ok) throw await refused(response, send.name);
  if (sessionId) {
    await response.body?.cancel();
    return sessionId;
  }
  const started = ((await response.json()) as { session_id?: string }).session_id;
  if (!started) throw new SendError("Dropbox did not start taking the file.");
  return started;
}

/** Sends this turn's pieces, keeping the place after each, and says where it got to. */
export async function uploadPieces(
  upload: DropboxUpload,
  patch: Patch,
): Promise<{ offset: number; sessionId: string | undefined }> {
  let offset = upload.send.offset;
  let sessionId = upload.send.sessionId;
  for (let turn = 0; turn < PIECES_PER_TURN; turn++) {
    const piece = nextPiece(offset, upload.size);
    if (!piece) break;
    const bytes = await readPiece(upload.link, piece.start, piece.end);
    sessionId = await sendPiece(upload, bytes, offset, sessionId);
    offset += bytes.byteLength;
    await patch({ offset, sessionId });
  }
  return { offset, sessionId };
}

/** Closes the upload session into the file, and marks it done. */
export async function finishUpload(
  upload: DropboxUpload,
  offset: number,
  sessionId: string | undefined,
  patch: Patch,
): Promise<void> {
  const { token, row, home, send, commit } = upload;
  const finished = await content(
    token,
    row,
    home,
    "files/upload_session/finish",
    { cursor: { session_id: sessionId, offset }, commit },
    null,
  );
  if (!finished.ok) throw await refused(finished, send.name);
  const meta = (await finished.json()) as DropboxEntry;
  await patch({ status: "done", dropboxPath: meta.path_display ?? commit.path });
}

/** Why a send failed, in words for the person. */
export const sendErrorText = (error: unknown): string =>
  error instanceof SendError || error instanceof DropboxSignInError
    ? error.message
    : "Dropbox or the storage could not be reached.";
