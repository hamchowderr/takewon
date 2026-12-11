import {
  agentAnswerEmail,
  clientFeedbackEmail,
  mentionEmail,
  readyForReviewEmail,
  runFailedEmail,
} from "@takewon/email";
import { describe, expect, test } from "vitest";

import type { Doc } from "../_generated/dataModel";
import { alertEmail } from "./alertEmail";

const branding = { appName: "takewon" };
const at = {
  teamName: "Studio",
  link: "https://app.example/x",
  settingsUrl: "https://app.example/s",
};

function alert(kind: string, more: Partial<Doc<"alerts">> = {}) {
  return {
    kind,
    automationName: "Daily reel",
    stepName: "Captions",
    message: "Something to say",
    retries: 0,
    ...more,
  } as unknown as Doc<"alerts">;
}

describe("the email for an alert", () => {
  test("a mention names who wrote, or Someone", () => {
    expect(alertEmail(alert("mention", { from: "Maya" }), at, branding)).toEqual(
      mentionEmail(
        {
          teamName: "Studio",
          from: "Maya",
          reviewTitle: "Daily reel",
          comment: "Something to say",
          reviewUrl: at.link,
          settingsUrl: at.settingsUrl,
        },
        branding,
      ),
    );
    expect(alertEmail(alert("mention"), at, branding).text).toContain("Someone");
  });

  test("client feedback falls back to A client, ready for review to A deliverable", () => {
    expect(alertEmail(alert("client_feedback"), at, branding)).toEqual(
      clientFeedbackEmail(
        {
          teamName: "Studio",
          from: "A client",
          reviewTitle: "Daily reel",
          feedback: "Something to say",
          reviewUrl: at.link,
          settingsUrl: at.settingsUrl,
        },
        branding,
      ),
    );
    expect(alertEmail(alert("ready_for_review", { stepName: undefined }), at, branding)).toEqual(
      readyForReviewEmail(
        {
          teamName: "Studio",
          from: "Someone",
          projectName: "Daily reel",
          slot: "A deliverable",
          reviewUrl: at.link,
          settingsUrl: at.settingsUrl,
        },
        branding,
      ),
    );
  });

  test("an agent's answer has its own email", () => {
    expect(alertEmail(alert("agent_answer"), at, branding)).toEqual(
      agentAnswerEmail(
        {
          teamName: "Studio",
          reviewTitle: "Daily reel",
          answer: "Something to say",
          reviewUrl: at.link,
          settingsUrl: at.settingsUrl,
        },
        branding,
      ),
    );
  });

  test("any other kind is a failed run, with the failure explained", () => {
    const email = alertEmail(alert("run_failed", { retries: 2 }), at, branding);
    expect(email.subject).toBe(
      runFailedEmail(
        {
          teamName: "Studio",
          automationName: "Daily reel",
          stepName: "Captions",
          message: "Something to say",
          retries: 2,
          runUrl: at.link,
          settingsUrl: at.settingsUrl,
        },
        branding,
      ).subject,
    );
  });
});
