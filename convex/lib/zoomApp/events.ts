import { v, type ObjectType } from "convex/values";
import { internal } from "../../_generated/api";
import { type ActionCtx } from "../../_generated/server";
import { encryptSecret } from "../crypto";
import { isFromZoom, hmacHex, pickRecordingFile, startOf, type ZoomMeeting } from "../zoom";
import { appFor } from "./app";

export const takeEventArgs = {
  body: v.string(),
  timestamp: v.string(),
  signature: v.string(),
  // True: the event came to the whole-account app's address.
  wholeAccount: v.optional(v.boolean()),
};

export async function takeZoomEvent(
  ctx: ActionCtx,
  args: ObjectType<typeof takeEventArgs>,
): Promise<EventAnswer> {
  const whole = args.wholeAccount ?? false;
  const secret = appFor(whole).webhookSecret;
  if (!secret) return { status: 503 };
  let event: {
    event?: string;
    download_token?: string;
    payload?: {
      plainToken?: string;
      user_id?: string;
      account_id?: string;
      object?: ZoomMeeting;
    };
  };
  try {
    event = JSON.parse(args.body);
  } catch {
    return { status: 400 };
  }
  // Zoom checks the address is ours when it is saved, and every few days after.
  if (event.event === "endpoint.url_validation") {
    const plainToken = event.payload?.plainToken;
    if (typeof plainToken !== "string" || !plainToken) return { status: 400 };
    return {
      status: 200,
      json: { plainToken, encryptedToken: await hmacHex(secret, plainToken) },
    };
  }
  if (!(await isFromZoom(secret, args.timestamp, args.body, args.signature, Date.now()))) {
    return { status: 401 };
  }

  if (event.event === "app_deauthorized") {
    if (whole && event.payload?.account_id) {
      await ctx.runMutation(internal.zoom.forgetZoomUser, {
        zoomUserId: event.payload.user_id ?? "",
        zoomAccountId: event.payload.account_id,
      });
    } else if (!whole && event.payload?.user_id) {
      await ctx.runMutation(internal.zoom.forgetZoomUser, { zoomUserId: event.payload.user_id });
    }
    return { status: 204 };
  }

  if (event.event === "recording.completed") {
    const meeting = event.payload?.object;
    const file = pickRecordingFile(meeting?.recording_files);
    if (!meeting?.host_id || !meeting.uuid || !file) return { status: 204 };
    const accountId = event.payload?.account_id ?? "";
    if (whole && !accountId) return { status: 204 };
    const connections = await ctx.runQuery(internal.zoom.connectionsOf, {
      zoomUserId: meeting.host_id,
      ...(whole ? { zoomAccountId: accountId } : {}),
    });
    for (const connection of connections) {
      if (!connection.autoImport) continue;
      await ctx.runMutation(internal.zoom.startImport, {
        connectionId: connection._id,
        meeting: {
          uuid: meeting.uuid,
          topic: meeting.topic || "Zoom meeting",
          startTime: startOf(meeting, Date.now()),
          file,
        },
        ...(event.download_token
          ? { downloadTokenCipher: await encryptSecret(event.download_token) }
          : {}),
      });
    }
  }
  // Events the app does not use are still answered, so Zoom does not send them again.
  return { status: 204 };
}

export type EventAnswer = { status: number; json?: Record<string, string> };
