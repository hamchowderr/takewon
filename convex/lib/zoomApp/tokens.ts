import { internal } from "../../_generated/api";
import type { Doc, Id } from "../../_generated/dataModel";
import { type ActionCtx } from "../../_generated/server";
import { decryptSecret, encryptSecret } from "../crypto";
import { RENEW_MS, DOWNLOAD_TOKEN_MS, oauthBase, basicAuth } from "./app";

export interface ZoomTokens {
  access_token: string;
  refresh_token: string;
  expires_in: number;
}

export class ZoomSignInError extends Error {}

/**
 * A working access token for a connected Zoom account, renewed when it runs low. Zoom
 * hands out a new refresh token each time, so the new one is kept straight away.
 */
export async function accessTokenFor(
  ctx: ActionCtx,
  connectionId: Id<"zoomConnections">,
): Promise<string> {
  const row: Doc<"zoomConnections"> | null = await ctx.runQuery(
    internal.integrations.zoom.connection,
    {
      connectionId,
    },
  );
  if (!row) throw new ZoomSignInError("This Zoom account is no longer connected.");
  if (row.expiresAt - Date.now() > RENEW_MS) return await decryptSecret(row.accessTokenCipher);
  const response = await fetch(`${oauthBase()}/oauth/token`, {
    method: "POST",
    headers: {
      authorization: basicAuth(row.wholeAccount),
      "content-type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams({
      grant_type: "refresh_token",
      refresh_token: await decryptSecret(row.refreshTokenCipher),
    }).toString(),
  });
  const token = (response.ok ? await response.json() : {}) as Partial<ZoomTokens>;
  if (!token.access_token || !token.refresh_token) {
    throw new ZoomSignInError("Zoom no longer accepts this account's sign-in. Connect Zoom again.");
  }
  await ctx.runMutation(internal.integrations.zoom.saveTokens, {
    connectionId,
    accessTokenCipher: await encryptSecret(token.access_token),
    refreshTokenCipher: await encryptSecret(token.refresh_token),
    expiresAt: Date.now() + (token.expires_in ?? 3600) * 1000,
  });
  return token.access_token;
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
    {
      zoomImportId,
    },
  );
  if (!found) throw new ZoomSignInError("This Zoom recording is no longer being brought in.");
  if (found.downloadTokenCipher && Date.now() - found._creationTime < DOWNLOAD_TOKEN_MS) {
    return { Authorization: `Bearer ${await decryptSecret(found.downloadTokenCipher)}` };
  }
  return { Authorization: `Bearer ${await accessTokenFor(ctx, found.connectionId)}` };
}
