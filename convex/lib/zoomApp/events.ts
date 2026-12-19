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

type ZoomEvent = {
  event?: string;
  download_token?: string;
  payload?: {
    plainToken?: string;
    user_id?: string;
    account_id?: string;
    object?: ZoomMeeting;
  };
};

/** Zoom checks the address is ours when it is saved, and every few days after. */
async function validationAnswer(secret: string, event: ZoomEvent): Promise<EventAnswer> {
  const plainToken = event.payload?.plainToken;
  if (typeof plainToken !== "string" || !plainToken) return { status: 400 };
  return {
    status: 200,
    json: { plainToken, encryptedToken: await hmacHex(secret, plainToken) },
  };
}

/**
 * Whose connection to forget when the app is removed: the whole account's for the
 * account-wide app, one person's otherwise. Null when the event names neither.
 */
export function whoToForget(
  event: ZoomEvent,
  whole: boolean,
): { zoomUserId: string; zoomAccountId?: string } | null {
  const { user_id: userId, account_id: accountId } = event.payload ?? {};
  if (whole) return accountId ? { zoomUserId: userId ?? "", zoomAccountId: accountId } : null;
  return userId ? { zoomUserId: userId } : null;
}

/** A finished recording goes into each of the host's connections that import by themselves. */
async function importRecording(ctx: ActionCtx, event: ZoomEvent, whole: boolean): Promise<void> {
  const meeting = event.payload?.object;
  const file = pickRecordingFile(meeting?.recording_files);
  if (!meeting?.host_id || !meeting.uuid || !file) return;
  const accountId = event.payload?.account_id ?? "";
  if (whole && !accountId) return;
  const connections = await ctx.runQuery(internal.integrations.zoom.connectionsOf, {
    zoomUserId: meeting.host_id,
    ...(whole ? { zoomAccountId: accountId } : {}),
  });
  for (const connection of connections.filter((one) => one.autoImport)) {
    await ctx.runMutation(internal.integrations.zoom.startImport, {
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

export async function takeZoomEvent(
  ctx: ActionCtx,
  args: ObjectType<typeof takeEventArgs>,
): Promise<EventAnswer> {
  const whole = args.wholeAccount ?? false;
  const secret = appFor(whole).webhookSecret;
  if (!secret) return { status: 503 };
  let event: ZoomEvent;
  try {
    event = JSON.parse(args.body);
  } catch {
    return { status: 400 };
  }
  if (event.event === "endpoint.url_validation") return await validationAnswer(secret, event);
  if (!(await isFromZoom(secret, args.timestamp, args.body, args.signature, Date.now()))) {
    return { status: 401 };
  }
  if (event.event === "app_deauthorized") {
    const forget = whoToForget(event, whole);
    if (forget) await ctx.runMutation(internal.integrations.zoom.forgetZoomUser, forget);
  }
  if (event.event === "recording.completed") await importRecording(ctx, event, whole);
  // Events the app does not use are still answered, so Zoom does not send them again.
  return { status: 204 };
}

export type EventAnswer = { status: number; json?: Record<string, string> };
