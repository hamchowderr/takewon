import { internal } from "../../_generated/api";
import type { Doc, Id } from "../../_generated/dataModel";
import { type ActionCtx } from "../../_generated/server";
import { accessTokenOf, RenewalFailedError, SignInLostError } from "../accountTokens";
import { googleUrls } from "../googleMeet";
import { RENEW_MS, DOWNLOAD_FRESH_MS } from "./app";

export class GoogleSignInError extends Error {}

/**
 * A working access token for a connected Google account, renewed when it has less than
 * `freshFor` left. Better Auth holds the sign-in (lib/googleLink.ts).
 */
export async function accessTokenFor(
  ctx: ActionCtx,
  connectionId: Id<"googleMeetConnections">,
  freshFor = RENEW_MS,
): Promise<string> {
  const row: Doc<"googleMeetConnections"> | null = await ctx.runQuery(
    internal.integrations.googleMeet.connection,
    { connectionId },
  );
  if (!row) throw new GoogleSignInError("This Google account is no longer connected.");
  if (!row.authAccountId) {
    // Only between a deploy and its move of sign-ins (team/accountMoves.ts).
    throw new GoogleSignInError("This Google sign-in is being moved. Try again in a minute.");
  }
  try {
    return await accessTokenOf(ctx, row.authAccountId, freshFor);
  } catch (error) {
    if (error instanceof RenewalFailedError) {
      throw new GoogleSignInError(error.message, { cause: error });
    }
    if (!(error instanceof SignInLostError)) throw error;
    await ctx.runMutation(internal.integrations.googleMeet.markSignInLost, { connectionId });
    throw new GoogleSignInError(
      "Google no longer accepts this account's sign-in. Connect Google Meet again in Settings.",
    );
  }
}

/** The address the toolkit fetches a recording's file from, in the organizer's Drive. */
export function downloadUrl(driveFileId: string): string {
  return `${googleUrls().drive}/files/${driveFileId}?alt=media`;
}

/**
 * The sign-in header the toolkit sends to Drive when it fetches a recording. Made when the
 * job is sent, so it is never kept with the job.
 */
export async function googleMeetDownloadHeaders(
  ctx: ActionCtx,
  googleMeetImportId: Id<"googleMeetImports">,
): Promise<{ Authorization: string }> {
  const found: Doc<"googleMeetImports"> | null = await ctx.runQuery(
    internal.integrations.googleMeet.importForJob,
    { googleMeetImportId },
  );
  if (!found) {
    throw new GoogleSignInError("This Google Meet recording is no longer being brought in.");
  }
  return {
    Authorization: `Bearer ${await accessTokenFor(ctx, found.connectionId, DOWNLOAD_FRESH_MS)}`,
  };
}
