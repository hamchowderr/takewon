import { type Branding, compose } from "./messages";
import { oneLine } from "./text";

/** Shortens someone's message but keeps its line breaks, for a quote. */
function clip(value: string, max: number): string {
  const tidy = value
    .replace(/\r\n?/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return tidy.length > max ? `${tidy.slice(0, max - 1)}…` : tidy;
}

/** Who signs the welcome email in Takewon's own copy. */
export const FOUNDER = { name: "Chowderr", role: "Founder, takewon" } as const;

export function verificationEmail(args: { name?: string; url: string }, branding: Branding) {
  return compose(
    "Confirm your email address",
    {
      heading: "Confirm your email address",
      paragraphs: [
        `${args.name ? `Hi ${oneLine(args.name, 60)}, c` : "C"}onfirm this is your address so you can sign in and we can reach you about your automations.`,
      ],
      button: { label: "Confirm email address", url: args.url },
      footnote: "If you did not ask for this, you can ignore this email.",
    },
    branding,
  );
}

/** Sent to the old address when someone asks to move their account to a new one. */
export function emailChangeEmail(
  args: { name?: string; newEmail: string; url: string },
  branding: Branding,
) {
  const next = oneLine(args.newEmail, 120);
  return compose(
    "Approve your new email address",
    {
      heading: "Approve your new email address",
      paragraphs: [
        `${args.name ? `Hi ${oneLine(args.name, 60)}, s` : "S"}omeone asked to move this account to ${next}.`,
        `Approve it here, then confirm from the email we send to ${next}. Until both are done, you keep signing in with this address.`,
      ],
      button: { label: "Approve the change", url: args.url },
      footnote:
        "If that was not you, ignore this email and change your password: nothing moves without this link.",
    },
    branding,
  );
}

/** Sent after a password is changed or reset, so a change nobody asked for is noticed. */
export function passwordChangedEmail(args: { name?: string; url: string }, branding: Branding) {
  return compose(
    "Your password was changed",
    {
      heading: "Your password was changed",
      paragraphs: [
        `${args.name ? `Hi ${oneLine(args.name, 60)}, t` : "T"}he password for this account was just changed.`,
      ],
      button: { label: "Reset it again", url: args.url },
      footnote: "If that was you, there is nothing to do.",
    },
    branding,
  );
}

export function passwordResetEmail(args: { name?: string; url: string }, branding: Branding) {
  return compose(
    "Reset your password",
    {
      heading: "Reset your password",
      paragraphs: [
        `${args.name ? `Hi ${oneLine(args.name, 60)}, s` : "S"}omeone asked to reset the password for this account. The link works for one hour.`,
      ],
      button: { label: "Choose a new password", url: args.url },
      footnote: "If that was not you, ignore this email and your password stays as it is.",
    },
    branding,
  );
}

export function invitationEmail(
  args: { teamName: string; inviterName?: string; role: string; url: string },
  branding: Branding,
) {
  const team = oneLine(args.teamName, 60);
  const inviter = args.inviterName ? oneLine(args.inviterName, 60) : "Someone";
  return compose(
    `${inviter} invited you to ${team}`,
    {
      heading: `Join ${team}`,
      paragraphs: [
        `${inviter} invited you to join the team ${team} as ${args.role === "admin" ? "an admin" : `a ${oneLine(args.role, 20)}`}.`,
        "Sign in or create an account with this email address to accept.",
      ],
      button: { label: "Accept invitation", url: args.url },
      footnote: "If you were not expecting this, you can ignore it.",
    },
    branding,
  );
}

export function runFailedEmail(
  args: {
    teamName?: string;
    automationName: string;
    stepName?: string;
    message: string;
    retries: number;
    runUrl: string;
    settingsUrl: string;
  },
  branding: Branding,
) {
  const automation = oneLine(args.automationName, 80);
  const tries =
    args.retries === 0
      ? "It was not tried again."
      : `It was tried again ${args.retries} ${args.retries === 1 ? "time" : "times"} first.`;
  return compose(
    `Run failed: ${automation}`,
    {
      heading: `A run of ${automation} failed`,
      paragraphs: [
        `${args.stepName ? `The step "${oneLine(args.stepName, 80)}" failed` : "A step failed"}${args.teamName ? ` in ${oneLine(args.teamName, 60)}` : ""}. ${tries}`,
        `What went wrong: ${oneLine(args.message, 600)}`,
      ],
      button: { label: "Open the run", url: args.runUrl },
      reason: "You get this because you are on the team.",
      settingsUrl: args.settingsUrl,
    },
    branding,
  );
}

export function approvalWaitingEmail(
  args: {
    teamName?: string;
    automationName: string;
    stepName?: string;
    /** What the run is waiting for, such as when it decides by itself. */
    note: string;
    runUrl: string;
    settingsUrl: string;
  },
  branding: Branding,
) {
  const automation = oneLine(args.automationName, 80);
  const step = args.stepName ? oneLine(args.stepName, 80) : "Approval";
  return compose(
    `Waiting for your approval: ${automation}`,
    {
      heading: `${automation} is waiting for you`,
      paragraphs: [
        `A run reached the step "${step}"${args.teamName ? ` in ${oneLine(args.teamName, 60)}` : ""} and is paused until someone approves or rejects it.`,
        oneLine(args.note, 300),
      ],
      button: { label: "Review it", url: args.runUrl },
      reason: "You get this because you were asked to review.",
      settingsUrl: args.settingsUrl,
    },
    branding,
  );
}

export function approvalTimedOutEmail(
  args: {
    teamName?: string;
    automationName: string;
    stepName?: string;
    /** What it decided, in a sentence, such as "Nobody decided within 1 day, so it was rejected." */
    outcome: string;
    runUrl: string;
    settingsUrl: string;
  },
  branding: Branding,
) {
  const automation = oneLine(args.automationName, 80);
  const step = args.stepName ? oneLine(args.stepName, 80) : "Approval";
  return compose(
    `An approval ran out of time: ${automation}`,
    {
      heading: `Nobody decided ${automation} in time`,
      paragraphs: [
        `The step "${step}"${args.teamName ? ` in ${oneLine(args.teamName, 60)}` : ""} reached its time limit and decided by itself.`,
        oneLine(args.outcome, 300),
      ],
      button: { label: "Open the run", url: args.runUrl },
      reason: "You get this because you were asked to review.",
      settingsUrl: args.settingsUrl,
    },
    branding,
  );
}

export function mentionEmail(
  args: {
    teamName?: string;
    from: string;
    reviewTitle: string;
    comment: string;
    reviewUrl: string;
    settingsUrl: string;
  },
  branding: Branding,
) {
  const from = oneLine(args.from, 60);
  const review = oneLine(args.reviewTitle, 80);
  return compose(
    `${from} mentioned you in ${review}`,
    {
      heading: `${from} mentioned you`,
      paragraphs: [
        `In the review "${review}"${args.teamName ? ` in ${oneLine(args.teamName, 60)}` : ""}:`,
      ],
      quote: oneLine(args.comment, 600),
      button: { label: "Open the review", url: args.reviewUrl },
      settingsUrl: args.settingsUrl,
    },
    branding,
  );
}

/** The agent answered the question the person tagged it with in a review comment. */
export function agentAnswerEmail(
  args: {
    teamName?: string;
    reviewTitle: string;
    answer: string;
    reviewUrl: string;
    settingsUrl: string;
  },
  branding: Branding,
) {
  const review = oneLine(args.reviewTitle, 80);
  return compose(
    `The agent answered you in ${review}`,
    {
      heading: "The agent answered your question",
      paragraphs: [
        `In the review "${review}"${args.teamName ? ` in ${oneLine(args.teamName, 60)}` : ""}:`,
        `"${oneLine(args.answer, 600)}"`,
      ],
      button: { label: "Open the review", url: args.reviewUrl },
      footnote: `To stop these emails, change your notification settings: ${args.settingsUrl}`,
    },
    branding,
  );
}

/** A client said something through a review's share link: a comment or their verdict. */
export function clientFeedbackEmail(
  args: {
    teamName?: string;
    from: string;
    reviewTitle: string;
    feedback: string;
    reviewUrl: string;
    settingsUrl: string;
  },
  branding: Branding,
) {
  const from = oneLine(args.from, 60);
  const review = oneLine(args.reviewTitle, 80);
  return compose(
    `${from} left feedback on ${review}`,
    {
      heading: `${from} left feedback`,
      paragraphs: [
        `${from} opened the link to the review "${review}"${args.teamName ? ` from ${oneLine(args.teamName, 60)}` : ""}:`,
      ],
      quote: oneLine(args.feedback, 600),
      button: { label: "Open the review", url: args.reviewUrl },
      settingsUrl: args.settingsUrl,
    },
    branding,
  );
}

/** A new version went into a project's slot and is waiting in its review room. */
export function readyForReviewEmail(
  args: {
    teamName?: string;
    from: string;
    projectName: string;
    slot: string;
    reviewUrl: string;
    settingsUrl: string;
  },
  branding: Branding,
) {
  const project = oneLine(args.projectName, 80);
  const slot = oneLine(args.slot, 80);
  return compose(
    `${slot} in ${project} is ready for review`,
    {
      heading: `${slot} is ready for review`,
      paragraphs: [
        `${oneLine(args.from, 60)} added a new version of "${slot}" to the project "${project}"${args.teamName ? ` in ${oneLine(args.teamName, 60)}` : ""}.`,
      ],
      button: { label: "Open the review", url: args.reviewUrl },
      settingsUrl: args.settingsUrl,
    },
    branding,
  );
}

export function clipFinishedEmail(
  args: {
    teamName?: string;
    automationName: string;
    summary: string;
    runUrl: string;
    settingsUrl: string;
  },
  branding: Branding,
) {
  const automation = oneLine(args.automationName, 80);
  return compose(
    `New files from ${automation}`,
    {
      heading: `${automation} finished`,
      paragraphs: [
        `${oneLine(args.summary, 300)}${args.teamName ? ` In ${oneLine(args.teamName, 60)}.` : ""}`,
      ],
      button: { label: "Open the run", url: args.runUrl },
      settingsUrl: args.settingsUrl,
    },
    branding,
  );
}

export function footageProblemEmail(
  args: {
    teamName?: string;
    automationName: string;
    /** The summary on its first line, then one line per file. */
    message: string;
    runUrl: string;
    settingsUrl: string;
  },
  branding: Branding,
) {
  const automation = oneLine(args.automationName, 80);
  const [summary, ...files] = args.message.split("\n");
  return compose(
    `Footage needs another look in ${automation}`,
    {
      heading: "Footage needs another look",
      paragraphs: [
        `${oneLine(summary ?? "", 300)}${args.teamName ? ` In ${oneLine(args.teamName, 60)}.` : ""}`,
        ...files.slice(0, 10).map((line) => oneLine(line, 400)),
      ],
      button: { label: "Open the run", url: args.runUrl },
      settingsUrl: args.settingsUrl,
    },
    branding,
  );
}

export function rightsEndingEmail(
  args: {
    teamName?: string;
    creator: string;
    client?: string;
    summary: string;
    creatorsUrl: string;
    settingsUrl: string;
  },
  branding: Branding,
) {
  const creator = oneLine(args.creator, 80);
  const title = args.client
    ? `${creator}'s rights for ${oneLine(args.client, 80)} end soon`
    : `Usage rights for ${creator} end soon`;
  return compose(
    title,
    {
      heading: title,
      paragraphs: [
        `${oneLine(args.summary, 300)}${args.teamName ? ` In ${oneLine(args.teamName, 60)}.` : ""}`,
      ],
      button: { label: "Open the creator", url: args.creatorsUrl },
      settingsUrl: args.settingsUrl,
    },
    branding,
  );
}

/** One line in a daily summary. */
export type DigestItem = { title: string; detail?: string; url: string };

export function digestEmail(
  args: { teamName?: string; items: DigestItem[]; settingsUrl: string },
  branding: Branding,
) {
  const count = args.items.length;
  const shown = args.items.slice(0, 50);
  const team = args.teamName ? ` in ${oneLine(args.teamName, 60)}` : "";
  return compose(
    `Your daily summary: ${count} ${count === 1 ? "thing" : "things"} to know${team}`,
    {
      heading: `${count} ${count === 1 ? "thing" : "things"} since your last summary`,
      paragraphs: [
        `Here is what happened${team}.`,
        ...(count > shown.length
          ? [`The first ${shown.length} are below; the rest are in your Inbox.`]
          : []),
      ],
      items: shown.map((item) => ({
        title: oneLine(item.title, 160),
        ...(item.detail ? { detail: oneLine(item.detail, 240) } : {}),
        url: item.url,
      })),
      reason:
        "You get one summary a day because you chose it. You can get emails as they happen instead.",
      settingsUrl: args.settingsUrl,
    },
    branding,
  );
}

/**
 * Support answered someone's help request. Transactional: it is the answer they asked
 * for, so it has no unsubscribe. Replying to the email reaches nobody (toSend has no
 * inbound mail), so it sends them back to the app to answer.
 */
export function supportReplyEmail(
  args: {
    name?: string;
    number: number;
    subject: string;
    from: string;
    reply: string;
    ticketUrl: string;
  },
  branding: Branding,
) {
  const subject = oneLine(args.subject, 80);
  return compose(
    `Re: ${subject} [#${args.number}]`,
    {
      heading: `${oneLine(args.from, 60)} answered your question`,
      paragraphs: [
        `${args.name ? `Hi ${oneLine(args.name, 40)}, here` : "Here"} is the answer to "${subject}" (request #${args.number}):`,
      ],
      quote: clip(args.reply, 2000),
      button: { label: "Open the conversation", url: args.ticketUrl },
      footnote: `To answer, write in ${branding.appName} with the button above. Replies to this email are not read.`,
    },
    branding,
  );
}

/** For the people who answer support: a new help request, or a new message on one. */
export function supportTicketEmail(
  args: {
    kind: "new" | "message";
    number: number;
    subject: string;
    from: string;
    teamName?: string;
    body: string;
    ticketUrl: string;
  },
  branding: Branding,
) {
  const subject = oneLine(args.subject, 80);
  const from = oneLine(args.from, 60);
  const team = args.teamName ? ` from ${oneLine(args.teamName, 60)}` : "";
  return compose(
    args.kind === "new"
      ? `New help request #${args.number}: ${subject}`
      : `${from} wrote again on #${args.number}: ${subject}`,
    {
      heading: args.kind === "new" ? "A new help request" : `${from} wrote again`,
      paragraphs: [`${from}${team}, about "${subject}" (#${args.number}):`],
      quote: clip(args.body, 2000),
      button: { label: "Answer it", url: args.ticketUrl },
      reason: "You get this because you answer support for this copy of the app.",
    },
    branding,
  );
}

export function testEmail(args: { teamName?: string }, branding: Branding) {
  return compose(
    "Email is working",
    {
      heading: "Email is working",
      paragraphs: [
        `This is a test from ${branding.appName}${args.teamName ? `, sent by ${oneLine(args.teamName, 60)}` : ""}. Alerts, sign-in emails and team invitations will arrive from this address.`,
      ],
    },
    branding,
  );
}
