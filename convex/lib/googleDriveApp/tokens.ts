import { internal } from "../../_generated/api";
import type { Doc, Id } from "../../_generated/dataModel";
import { type ActionCtx } from "../../_generated/server";
import { accessTokenOf, RenewalFailedError, SignInLostError } from "../accountTokens";

/**
 * The toolkit may hold a job in its queue before it fetches the file, so the sign-in it is
 * handed must have most of Google's hour left.
 */
const DOWNLOAD_FRESH_MS = 50 * 60 * 1000;

/** A Google sign-in started from Settings must come back within this long. */
/** An access token with less than this left is renewed before it is used. */
export const RENEW_MS = 5 * 60 * 1000;

export class DriveSignInError extends Error {}

/**
 * A working access token for a connected Drive, renewed when it has less than `freshFor`
 * left. Better Auth holds the sign-in (lib/googleLink.ts).
 */
export async function accessTokenFor(
  ctx: ActionCtx,
  connectionId: Id<"googleDriveConnections">,
  freshFor = RENEW_MS,
): Promise<string> {
  const row: Doc<"googleDriveConnections"> | null = await ctx.runQuery(
    internal.integrations.googleDrive.connection,
    { connectionId },
  );
  if (!row) throw new DriveSignInError("This Google Drive is no longer connected.");
  if (!row.authAccountId) {
    // Only between a deploy and its move of sign-ins (team/accountMoves.ts).
    throw new DriveSignInError("This Google sign-in is being moved. Try again in a minute.");
  }
  try {
    return await accessTokenOf(ctx, row.authAccountId, freshFor);
  } catch (error) {
    if (error instanceof RenewalFailedError) throw new DriveSignInError(error.message);
    if (!(error instanceof SignInLostError)) throw error;
    await ctx.runMutation(internal.integrations.googleDrive.markSignInLost, { connectionId });
    throw new DriveSignInError(
      "Google no longer accepts this account's sign-in. Connect Google Drive again in Settings.",
    );
  }
}

/**
 * The sign-in header the toolkit sends to Drive when it fetches a file. Made when the job
 * is sent, so it is never kept with the job.
 */
export async function googleDriveDownloadHeaders(
  ctx: ActionCtx,
  googleDriveImportId: Id<"googleDriveImports">,
): Promise<{ Authorization: string }> {
  const found: Doc<"googleDriveImports"> | null = await ctx.runQuery(
    internal.integrations.googleDrive.importForJob,
    { googleDriveImportId },
  );
  if (!found) throw new DriveSignInError("This file is no longer being brought in.");
  return {
    Authorization: `Bearer ${await accessTokenFor(ctx, found.connectionId, DOWNLOAD_FRESH_MS)}`,
  };
}
