import { internal } from "../../_generated/api";
import type { Doc, Id } from "../../_generated/dataModel";
import { type ActionCtx } from "../../_generated/server";
import { accessTokenOf, RenewalFailedError, SignInLostError } from "../accountTokens";
import { decryptSecret } from "../crypto";
import { DOWNLOAD_TOKEN_MS } from "./app";

export class ZoomSignInError extends Error {}

/**
 * A working access token for a connected Zoom account: the member's linked Zoom account
 * on Better Auth, renewed once when it runs low (Zoom hands out a new refresh token each
 * time, so two renewals at once would sign it out).
 */
export async function accessTokenFor(
  ctx: ActionCtx,
  connectionId: Id<"zoomConnections">,
): Promise<string> {
  const row: Doc<"zoomConnections"> | null = await ctx.runQuery(
    internal.integrations.zoom.connection,
    { connectionId },
  );
  if (!row) throw new ZoomSignInError("This Zoom account is no longer connected.");
  if (!row.authAccountId) {
    throw new ZoomSignInError(
      "This Zoom sign-in is being moved. If this keeps happening, connect Zoom again in Settings.",
    );
  }
  try {
    return await accessTokenOf(ctx, row.authAccountId);
  } catch (error) {
    if (error instanceof SignInLostError) {
      throw new ZoomSignInError(
        "Zoom no longer accepts this account's sign-in. Connect Zoom again.",
        { cause: error },
      );
    }
    if (error instanceof RenewalFailedError) {
      throw new ZoomSignInError("Zoom could not be reached. Try again in a minute.", {
        cause: error,
      });
    }
    throw error;
  }
}

/**
 * The sign-in header the toolkit sends to Zoom when it fetches a recording. Made when the
 * job is sent, so it is never kept with the job: Zoom's own download token while it is
 * good, otherwise the account's sign-in.
 */
export async function downloadHeadersFor(
  ctx: ActionCtx,
  zoomImportId: Id<"zoomImports">,
): Promise<{ Authorization: string }> {
  const found: Doc<"zoomImports"> | null = await ctx.runQuery(
    internal.integrations.zoom.importForJob,
    { zoomImportId },
  );
  if (!found) throw new ZoomSignInError("This Zoom recording is no longer being brought in.");
  if (found.downloadTokenCipher && Date.now() - found._creationTime < DOWNLOAD_TOKEN_MS) {
    return { Authorization: `Bearer ${await decryptSecret(found.downloadTokenCipher)}` };
  }
  return { Authorization: `Bearer ${await accessTokenFor(ctx, found.connectionId)}` };
}
