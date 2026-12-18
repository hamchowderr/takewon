import { announcementEmail, DEFAULT_APP_NAME, type AnnouncementAudience } from "@takewon/email";
import { ConvexError, v } from "convex/values";
import type { Doc } from "../../_generated/dataModel";

export const audience = v.union(
  v.literal("news"),
  v.literal("accounts"),
  v.literal("trial_teams"),
  v.literal("paid_teams"),
);
export type Audience = Doc<"broadcasts">["audience"];

export const draft = v.object({
  subject: v.string(),
  heading: v.optional(v.string()),
  body: v.string(),
  button: v.optional(v.object({ label: v.string(), url: v.string() })),
  audience,
});
export type Draft = {
  subject: string;
  heading?: string;
  body: string;
  button?: { label: string; url: string };
  audience: Audience;
};

/** What the email calls the reason someone got it. Only "news" is marketing. */
export const kindOf = (value: Audience): AnnouncementAudience =>
  value === "news" ? "news" : "accounts";

/** The address to print in the footer of other copies (ours prints Otaku Solutions'). */
export const postalAddress = () => process.env.EMAIL_POSTAL_ADDRESS?.trim() || undefined;

export function checkDraft(input: Draft): Draft {
  const subject = input.subject.trim();
  const body = input.body.trim();
  if (!subject) throw new ConvexError({ code: "invalid", message: "Write a subject." });
  if (subject.length > 150)
    throw new ConvexError({ code: "invalid", message: "Keep the subject under 150 characters." });
  if (!body) throw new ConvexError({ code: "invalid", message: "Write the email." });
  if (body.length > 20_000)
    throw new ConvexError({ code: "invalid", message: "That email is too long to send." });
  let button = input.button;
  if (button && (button.label.trim() || button.url.trim())) {
    if (!button.label.trim() || !/^https:\/\/\S+$/.test(button.url.trim())) {
      throw new ConvexError({
        code: "invalid",
        message: "A button needs a label and an https:// link.",
      });
    }
    button = { label: button.label.trim().slice(0, 60), url: button.url.trim() };
  } else button = undefined;
  return {
    subject,
    body,
    audience: input.audience,
    ...(input.heading?.trim() ? { heading: input.heading.trim().slice(0, 150) } : {}),
    ...(button ? { button } : {}),
  };
}

export function compose(input: Draft, appName: string) {
  return announcementEmail(
    {
      subject: input.subject,
      body: input.body,
      ...(input.heading ? { heading: input.heading } : {}),
      ...(input.button ? { button: input.button } : {}),
    },
    kindOf(input.audience),
    { appName },
    appName === DEFAULT_APP_NAME ? {} : { postalAddress: postalAddress() },
  );
}

export const fromName = () => process.env.EMAIL_FROM_NAME?.trim() || DEFAULT_APP_NAME;
