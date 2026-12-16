import { freeName, keyOfUrl } from "@takewon/automation-core";
import { callStep, getStep } from "@takewon/step-catalog";
import type { FunctionReturnType } from "convex/server";
import { v, type ObjectType } from "convex/values";
import { internal } from "../../_generated/api";
import type { Id } from "../../_generated/dataModel";
import { type ActionCtx } from "../../_generated/server";
import { type Bucket, bucketOf, copyObject, deleteObject, listObjects, presign } from "../bucket";
import {
  cleanPageUrl,
  RECORDING_LIMITS,
  RECORDINGS_FOLDER,
  recordingFileName,
  STATUS_WORDS,
  type WalkStep,
} from "../pageRecording";
import { signAgentToken } from "../../reviewAgent";
import { TAKE_TIMEOUT_MS, CONVERT_TIMEOUT_MS, LINK_SECONDS, NOT_SET_UP } from "./common";

type FoundAnswer = {
  steps?: WalkStep[];
  url?: string;
  title?: string;
  preview?: string | null;
  error?: string;
  code?: string;
};

export type AgentAnswer = {
  steps?: WalkStep[];
  durationMs?: number;
  error?: string;
  code?: string;
};

/** A problem a person can act on: kept on the recording, and the pool told it ended. */
class Stop extends Error {}

async function stop(ctx: ActionCtx, recordingId: Id<"takeRecordings">, problem: string) {
  await ctx.runMutation(internal.pageRecordings.failed, { recordingId, problem });
  throw new Stop(problem);
}

/** The toolkit's link for a converted file, from its answer. */
function linkOf(answer: unknown): string | null {
  const response = (answer as { response?: unknown } | null)?.response;
  if (typeof response === "string") return response;
  const url = (response as { file_url?: unknown; url?: unknown } | null) ?? null;
  if (typeof url?.file_url === "string") return url.file_url;
  if (typeof url?.url === "string") return url.url;
  return null;
}

type Making = NonNullable<FunctionReturnType<typeof internal.pageRecordings.forMaking>>;

/** A take with no address: the agent finds the page itself, and nothing is recorded yet. */
async function findThePage(ctx: ActionCtx, found: Making, agentUrl: string, secret: string) {
  const { recording } = found;
  const recordingId = recording._id;
  await ctx.runMutation(internal.pageRecordings.setStatus, { recordingId, status: "finding" });
  let answer: FoundAnswer | null = null;
  let status = 0;
  try {
    const response = await fetch(new URL("/takewon/find-page", agentUrl), {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${await signAgentToken(secret, recording.requestedBy)}`,
      },
      body: JSON.stringify({
        organizationId: recording.organizationId,
        line: found.line,
        notes: recording.notes,
        aspect: found.aspect,
        profile: found.profile,
        avoid: recording.avoid ?? [],
        script: found.script,
        site: recording.site ? { ...recording.site, about: "" } : null,
      }),
      signal: AbortSignal.timeout(TAKE_TIMEOUT_MS),
    });
    status = response.status;
    answer = (await response.json().catch(() => null)) as FoundAnswer | null;
  } catch {
    return await stop(ctx, recordingId, "The agent could not be reached. Try again in a moment.");
  }
  if (status === 422 && answer?.code === "need_site") {
    await ctx.runMutation(internal.pageRecordings.asking, {
      recordingId,
      question: answer.error ?? STATUS_WORDS.asking,
    });
    return;
  }
  const url = answer?.url ? cleanPageUrl(answer.url) : null;
  if (status !== 200 || !answer?.steps?.length || !url) {
    return await stop(ctx, recordingId, answer?.error ?? "The agent did not find a page.");
  }
  let previewId: Id<"_storage"> | null = null;
  if (answer.preview) {
    const bytes = Uint8Array.from(atob(answer.preview.slice(0, 4_000_000)), (c) => c.charCodeAt(0));
    previewId = await ctx.storage.store(new Blob([bytes], { type: "image/jpeg" }));
  }
  await ctx.runMutation(internal.pageRecordings.found, {
    recordingId,
    url,
    title: (answer.title ?? "").slice(0, 300),
    steps: answer.steps.slice(0, RECORDING_LIMITS.steps),
    previewId,
  });
}

export const makeArgs = { recordingId: v.id("takeRecordings") };

export async function makeRecording(
  ctx: ActionCtx,
  args: ObjectType<typeof makeArgs>,
): Promise<void> {
  const { recordingId } = args;
  try {
    const found = await ctx.runQuery(internal.pageRecordings.forMaking, args);
    if (!found || found.recording.status !== "queued") return;
    const { recording, connection } = found;
    const agentUrl = process.env.AGENT_URL;
    const secret = process.env.MASTRA_JWT_SECRET;
    if (!agentUrl || !secret) return await stop(ctx, recordingId, NOT_SET_UP);
    if (!connection?.storage) {
      return await stop(
        ctx,
        recordingId,
        "This team has no storage for files yet, so there is nowhere to keep the video.",
      );
    }
    if (recording.signInId && !found.profile) {
      return await stop(
        ctx,
        recordingId,
        "The sign-in picked for this take is not saved, or is no longer shared with you. Pick a sign-in and record it again.",
      );
    }
    if (!recording.again && !recording.url) {
      return await findThePage(ctx, found, agentUrl, secret);
    }
    await ctx.runMutation(internal.pageRecordings.setStatus, {
      recordingId,
      status: "recording",
    });

    const bucket = await bucketOf(connection);
    // The raw recording waits outside the team's folder until it is converted, so Files
    // never shows the .avi.
    const whole: Bucket = { ...bucket, root: "" };
    const rawKey = `page-recordings/${recording.organizationId}/${recordingId}-${Date.now()}.avi`;
    const uploadUrl = await presign(whole, "PUT", rawKey, LINK_SECONDS);

    let answer: AgentAnswer | null = null;
    let status = 0;
    try {
      const response = await fetch(new URL("/takewon/record", agentUrl), {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${await signAgentToken(secret, recording.requestedBy)}`,
        },
        body: JSON.stringify({
          organizationId: recording.organizationId,
          line: found.line,
          url: recording.url,
          notes: recording.notes,
          aspect: found.aspect,
          profile: found.profile,
          steps: recording.again && recording.steps?.length ? recording.steps : null,
          uploadUrl,
        }),
        signal: AbortSignal.timeout(TAKE_TIMEOUT_MS),
      });
      status = response.status;
      answer = (await response.json().catch(() => null)) as AgentAnswer | null;
    } catch {
      return await stop(
        ctx,
        recordingId,
        "The agent could not be reached. Record it again in a moment.",
      );
    }
    if (status !== 200 || !answer?.steps?.length) {
      const why =
        status === 409
          ? "Another page recording was being made on the agent server. Record it again in a moment."
          : (answer?.error ?? "The agent did not finish the recording.");
      return await stop(ctx, recordingId, why);
    }
    await ctx.runMutation(internal.pageRecordings.setStatus, {
      recordingId,
      status: "saving",
      steps: answer.steps.slice(0, RECORDING_LIMITS.steps),
    });

    // The toolkit turns the Motion-JPEG .avi into an MP4 that plays everywhere.
    const step = getStep("media-convert");
    if (!step) return await stop(ctx, recordingId, "This toolkit cannot convert videos.");
    let converted: string | null = null;
    try {
      converted = linkOf(
        await callStep(
          bucket,
          step,
          {
            media_url: await presign(whole, "GET", rawKey, LINK_SECONDS),
            format: "mp4",
            video_codec: "libx264",
            video_crf: 23,
          },
          { signal: AbortSignal.timeout(CONVERT_TIMEOUT_MS) },
        ),
      );
    } catch {
      converted = null;
    }
    if (!converted) {
      return await stop(ctx, recordingId, "The toolkit could not turn the recording into a video.");
    }

    const folder = RECORDINGS_FOLDER;
    const wanted = recordingFileName(found.number, found.line);
    const taken = new Set(
      (await listObjects(bucket, folder, 1)).map((object) => object.key.slice(folder.length)),
    );
    const fileName = freeName(wanted, (candidate) => taken.has(candidate));
    const key = `${folder}${fileName}`;
    const from = connection.storage.endpoint
      ? keyOfUrl(
          {
            endpoint: connection.storage.endpoint,
            bucket: connection.storage.bucket,
            ...(connection.storage.publicUrl ? { publicUrl: connection.storage.publicUrl } : {}),
          },
          converted,
        )
      : null;
    let size = 0;
    if (from !== null) {
      await copyObject(whole, from, `${bucket.root}${key}`);
      await deleteObject(whole, from).catch(() => undefined);
    } else {
      // The toolkit's link does not name a key in the bucket: copy the bytes over.
      const video = await fetch(converted, { signal: AbortSignal.timeout(CONVERT_TIMEOUT_MS) });
      if (!video.ok) {
        return await stop(ctx, recordingId, "The converted video could not be fetched.");
      }
      const bytes = await video.arrayBuffer();
      size = bytes.byteLength;
      const put = await fetch(await presign(bucket, "PUT", key, LINK_SECONDS), {
        method: "PUT",
        headers: { "content-type": "video/mp4" },
        body: bytes,
      });
      if (!put.ok)
        return await stop(ctx, recordingId, "The video could not be kept in your storage.");
    }
    await deleteObject(whole, rawKey).catch(() => undefined);
    if (!size) {
      const listed = await listObjects(bucket, key, 1);
      size = listed.find((object) => object.key === key)?.size ?? 0;
    }
    await ctx.runMutation(internal.pageRecordings.saved, {
      recordingId,
      key,
      fileName,
      size,
      durationMs: answer.durationMs ?? 0,
    });
  } catch (caught) {
    if (caught instanceof Stop) return;
    await ctx.runMutation(internal.pageRecordings.failed, {
      recordingId,
      problem: "The recording stopped part-way. Record it again.",
    });
  }
}
