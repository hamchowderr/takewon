import { isTransientStatus } from "@takewon/automation-core";
import { callStep, getStep, StepSetupError, ToolkitError } from "@takewon/step-catalog";
import { internal } from "../../_generated/api";
import type { Doc, Id } from "../../_generated/dataModel";
import { type ActionCtx } from "../../_generated/server";
import { RenewalFailedError } from "../accountTokens";
import { decryptSecret } from "../crypto";
import { joinEachWords } from "../disclosure";

import { UploadLinkError, withUploadLinks } from "../uploads/links";
import { GoogleSignInError } from "../googleMeetApp/tokens";

import { DriveSignInError } from "../googleDriveApp/tokens";
import { OneDriveSignInError } from "../../integrations/oneDrive";
import { ZoomSignInError } from "../zoomApp/tokens";
import { DropboxSignInError } from "../dropboxApi";
import { MicrosoftSignInError } from "../microsoftGraph";
import { withZoomSignIn, withMicrosoftLink, withVideoCookies } from "./send";

/** Errors whose message a person can act on; they fail the same way every time. */
const PLAIN_ERRORS = [
  UploadLinkError,
  StepSetupError,
  ZoomSignInError,
  GoogleSignInError,
  MicrosoftSignInError,
  DropboxSignInError,
  DriveSignInError,
  OneDriveSignInError,
];

/**
 * How a job that could not be sent fails. A request the toolkit refuses, or a file
 * that is gone, fails the same way every time (permanent). A toolkit that is busy,
 * restarting or out of reach may be back shortly (trouble at the toolkit), and so may a
 * service that could not renew a sign-in just now.
 */
export function failureOf(error: unknown): {
  message: string;
  permanent: boolean;
  toolkitTrouble: boolean;
} {
  if (error instanceof ToolkitError) {
    const transient = isTransientStatus(error.status);
    return {
      message: `The toolkit ${transient ? "was not ready for" : "refused"} the job (HTTP ${error.status}). ${error.body.slice(0, 300)}`,
      permanent: !transient,
      toolkitTrouble: transient,
    };
  }
  if (
    error instanceof RenewalFailedError ||
    (error as Error)?.cause instanceof RenewalFailedError
  ) {
    return { message: (error as Error).message, permanent: false, toolkitTrouble: false };
  }
  if (PLAIN_ERRORS.some((kind) => error instanceof kind)) {
    return { message: (error as Error).message, permanent: true, toolkitTrouble: false };
  }
  return { message: "The toolkit could not be reached.", permanent: false, toolkitTrouble: true };
}

/** The job's input with upload links, sign-ins and cookies filled in. */
async function inputOf(ctx: ActionCtx, job: Doc<"jobs">): Promise<unknown> {
  const linked = await withUploadLinks(ctx, job.organizationId, job.input);
  const zoom = await withZoomSignIn(ctx, job, linked);
  return await withVideoCookies(ctx, job, await withMicrosoftLink(ctx, job, zoom));
}

/** Where the toolkit tells this job's result. */
function webhookOf(job: Doc<"jobs">): string {
  const webhookUrl = new URL("/toolkit/webhook", process.env.CONVEX_SITE_URL);
  webhookUrl.searchParams.set("job", job._id);
  webhookUrl.searchParams.set("token", job.webhookToken);
  return webhookUrl.toString();
}

type Answer = { code?: number; job_id?: string; response?: unknown; message?: string } | null;

export async function dispatchJob(ctx: ActionCtx, args: { jobId: Id<"jobs"> }) {
  const loaded = await ctx.runQuery(internal.automations.jobs.loadForDispatch, {
    jobId: args.jobId,
  });
  if (!loaded) return;
  const { job, connection, words, spelling } = loaded;
  const step = getStep(job.stepId);
  if (!step) {
    await ctx.runMutation(internal.automations.jobs.finish, {
      jobId: job._id,
      ok: false,
      error: "This step is no longer in the catalog.",
      permanent: true,
    });
    return;
  }
  const webhookUrl = webhookOf(job);

  try {
    const answer = (await callStep(
      { baseUrl: connection.baseUrl, apiKey: await decryptSecret(connection.apiKeyCipher) },
      step,
      await inputOf(ctx, job),
      {
        webhookUrl,
        id: job._id,
        signal: AbortSignal.timeout(120_000),
        words: words && joinEachWords(words),
        spelling,
      },
    )) as Answer;

    if (job.sharedToolkit)
      await ctx.runMutation(internal.integrations.toolkitHealth.sharedWentFine, {});
    if (answer?.code === 200 && answer.response !== undefined) {
      // Some endpoints answer straight away instead of queueing.
      await ctx.runMutation(internal.automations.jobs.finish, {
        jobId: job._id,
        ok: true,
        result: answer.response,
      });
    } else {
      await ctx.runMutation(internal.automations.jobs.markRunning, {
        jobId: job._id,
        toolkitJobId: answer?.job_id ?? null,
      });
    }
  } catch (error) {
    const { message, permanent, toolkitTrouble } = failureOf(error);
    // A shared toolkit that is busy or out of reach gets less sent to it for a while.
    if (job.sharedToolkit && toolkitTrouble) {
      await ctx.runMutation(internal.integrations.toolkitHealth.sharedTrouble, {});
    }
    await ctx.runMutation(internal.automations.jobs.finish, {
      jobId: job._id,
      ok: false,
      error: message,
      permanent,
    });
  }
}
