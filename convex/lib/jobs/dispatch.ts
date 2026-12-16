import { isTransientStatus } from "@takewon/automation-core";
import { callStep, getStep, StepSetupError, ToolkitError } from "@takewon/step-catalog";
import { internal } from "../../_generated/api";
import type { Id } from "../../_generated/dataModel";
import { type ActionCtx } from "../../_generated/server";
import { decryptSecret } from "../crypto";

import { UploadLinkError, withUploadLinks } from "../uploads/links";
import { GoogleSignInError } from "../googleMeetApp/tokens";

import { DriveSignInError } from "../googleDriveApp/tokens";
import { OneDriveSignInError } from "../../oneDrive";
import { ZoomSignInError } from "../zoomApp/tokens";
import { DropboxSignInError } from "../dropboxApi";
import { MicrosoftSignInError } from "../microsoftGraph";
import { withZoomSignIn, withMicrosoftLink, withVideoCookies } from "./send";

export async function dispatchJob(ctx: ActionCtx, args: { jobId: Id<"jobs"> }) {
  const loaded = await ctx.runQuery(internal.jobs.loadForDispatch, { jobId: args.jobId });
  if (!loaded) return;
  const { job, connection, words } = loaded;
  const step = getStep(job.stepId);
  if (!step) {
    await ctx.runMutation(internal.jobs.finish, {
      jobId: job._id,
      ok: false,
      error: "This step is no longer in the catalog.",
      permanent: true,
    });
    return;
  }

  const webhookUrl = new URL("/toolkit/webhook", process.env.CONVEX_SITE_URL);
  webhookUrl.searchParams.set("job", job._id);
  webhookUrl.searchParams.set("token", job.webhookToken);

  try {
    const answer = (await callStep(
      { baseUrl: connection.baseUrl, apiKey: await decryptSecret(connection.apiKeyCipher) },
      step,
      await withVideoCookies(
        ctx,
        job,
        await withMicrosoftLink(
          ctx,
          job,
          await withZoomSignIn(ctx, job, await withUploadLinks(ctx, job.organizationId, job.input)),
        ),
      ),
      {
        webhookUrl: webhookUrl.toString(),
        id: job._id,
        signal: AbortSignal.timeout(120_000),
        words,
      },
    )) as { code?: number; job_id?: string; response?: unknown; message?: string } | null;

    if (job.sharedToolkit) await ctx.runMutation(internal.toolkitHealth.sharedWentFine, {});
    if (answer?.code === 200 && answer.response !== undefined) {
      // Some endpoints answer straight away instead of queueing.
      await ctx.runMutation(internal.jobs.finish, {
        jobId: job._id,
        ok: true,
        result: answer.response,
      });
    } else {
      await ctx.runMutation(internal.jobs.markRunning, {
        jobId: job._id,
        toolkitJobId: answer?.job_id ?? null,
      });
    }
  } catch (error) {
    const message =
      error instanceof ToolkitError
        ? `The toolkit ${isTransientStatus(error.status) ? "was not ready for" : "refused"} the job (HTTP ${error.status}). ${error.body.slice(0, 300)}`
        : error instanceof UploadLinkError ||
            error instanceof StepSetupError ||
            error instanceof ZoomSignInError ||
            error instanceof GoogleSignInError ||
            error instanceof MicrosoftSignInError ||
            error instanceof DropboxSignInError ||
            error instanceof DriveSignInError ||
            error instanceof OneDriveSignInError
          ? error.message
          : "The toolkit could not be reached.";
    // A request the toolkit refuses, or a file that is gone, fails the same way every
    // time. A toolkit that is busy, restarting or out of reach may be back shortly.
    const permanent =
      error instanceof ToolkitError
        ? !isTransientStatus(error.status)
        : error instanceof UploadLinkError ||
          error instanceof StepSetupError ||
          error instanceof ZoomSignInError ||
          error instanceof GoogleSignInError ||
          error instanceof MicrosoftSignInError ||
          error instanceof DropboxSignInError ||
          error instanceof DriveSignInError ||
          error instanceof OneDriveSignInError;
    // A shared toolkit that is busy or out of reach gets less sent to it for a while.
    const toolkitTrouble =
      error instanceof ToolkitError ? isTransientStatus(error.status) : !permanent;
    if (job.sharedToolkit && toolkitTrouble) {
      await ctx.runMutation(internal.toolkitHealth.sharedTrouble, {});
    }
    await ctx.runMutation(internal.jobs.finish, {
      jobId: job._id,
      ok: false,
      error: message,
      permanent,
    });
  }
}
