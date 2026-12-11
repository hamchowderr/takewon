import { explainFailure } from "@takewon/automation-core";
import {
  agentAnswerEmail,
  approvalTimedOutEmail,
  approvalWaitingEmail,
  type Branding,
  clientFeedbackEmail,
  clipFinishedEmail,
  type Composed,
  footageProblemEmail,
  mentionEmail,
  readyForReviewEmail,
  rightsEndingEmail,
  runFailedEmail,
} from "@takewon/email";

import type { Doc } from "../_generated/dataModel";

/** Where an alert's email links go, and the team it names. */
export type AlertLinks = { teamName?: string; link: string; settingsUrl: string };

type Writes = (alert: Doc<"alerts">, at: AlertLinks, branding: Branding) => Composed;

/** The email for each kind of alert. Any other kind is a run that failed. */
const BY_KIND: Partial<Record<Doc<"alerts">["kind"], Writes>> = {
  approval_waiting: (alert, { teamName, link, settingsUrl }, branding) =>
    approvalWaitingEmail(
      {
        teamName,
        automationName: alert.automationName,
        stepName: alert.stepName,
        note: alert.message,
        runUrl: link,
        settingsUrl,
      },
      branding,
    ),
  approval_timed_out: (alert, { teamName, link, settingsUrl }, branding) =>
    approvalTimedOutEmail(
      {
        teamName,
        automationName: alert.automationName,
        stepName: alert.stepName,
        outcome: alert.message,
        runUrl: link,
        settingsUrl,
      },
      branding,
    ),
  mention: (alert, { teamName, link, settingsUrl }, branding) =>
    mentionEmail(
      {
        teamName,
        from: alert.from ?? "Someone",
        reviewTitle: alert.automationName,
        comment: alert.message,
        reviewUrl: link,
        settingsUrl,
      },
      branding,
    ),
  agent_answer: (alert, { teamName, link, settingsUrl }, branding) =>
    agentAnswerEmail(
      {
        teamName,
        reviewTitle: alert.automationName,
        answer: alert.message,
        reviewUrl: link,
        settingsUrl,
      },
      branding,
    ),
  ready_for_review: (alert, { teamName, link, settingsUrl }, branding) =>
    readyForReviewEmail(
      {
        teamName,
        from: alert.from ?? "Someone",
        projectName: alert.automationName,
        slot: alert.stepName ?? "A deliverable",
        reviewUrl: link,
        settingsUrl,
      },
      branding,
    ),
  footage_problem: (alert, { teamName, link, settingsUrl }, branding) =>
    footageProblemEmail(
      {
        teamName,
        automationName: alert.automationName,
        message: alert.message,
        runUrl: link,
        settingsUrl,
      },
      branding,
    ),
  rights_ending: (alert, { teamName, link, settingsUrl }, branding) =>
    rightsEndingEmail(
      {
        teamName,
        creator: alert.automationName,
        client: alert.stepName,
        summary: alert.message,
        creatorsUrl: link,
        settingsUrl,
      },
      branding,
    ),
  clip_finished: (alert, { teamName, link, settingsUrl }, branding) =>
    clipFinishedEmail(
      {
        teamName,
        automationName: alert.automationName,
        summary: alert.message,
        runUrl: link,
        settingsUrl,
      },
      branding,
    ),
  client_feedback: (alert, { teamName, link, settingsUrl }, branding) =>
    clientFeedbackEmail(
      {
        teamName,
        from: alert.from ?? "A client",
        reviewTitle: alert.automationName,
        feedback: alert.message,
        reviewUrl: link,
        settingsUrl,
      },
      branding,
    ),
};

function runFailed(
  alert: Doc<"alerts">,
  { teamName, link, settingsUrl }: AlertLinks,
  branding: Branding,
) {
  return runFailedEmail(
    {
      teamName,
      automationName: alert.automationName,
      stepName: alert.stepName,
      message: explainFailure(alert.message).reason,
      retries: alert.retries,
      runUrl: link,
      settingsUrl,
    },
    branding,
  );
}

/** The email that tells a member about one alert. */
export function alertEmail(alert: Doc<"alerts">, at: AlertLinks, branding: Branding): Composed {
  return (BY_KIND[alert.kind] ?? runFailed)(alert, at, branding);
}
