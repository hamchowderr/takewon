// The emails this app sends, written once as plain data: a subject, a text version and
// an HTML version. Nothing here sends anything.

import { oneLine } from "./text";

export type Composed = {
  subject: string;
  text: string;
  html: string;
  /** Extra headers to send with it, such as one-click unsubscribe. */
  headers?: Record<string, string>;
  /** Where a reply goes, when it should reach a person rather than the sending address. */
  replyTo?: string;
};

/** Where `withUnsubscribe` puts its link in an email's footer. */
const UNSUBSCRIBE_SLOT = "<!--unsubscribe-->";

export type Branding = {
  /** Shown as the sender's name and in the footer. */
  appName: string;
  /**
   * The address a person answers at (EMAIL_REPLY_TO). Replies go there, and the footer
   * says so. Left out: no help line.
   */
  supportEmail?: string;
};

export const DEFAULT_APP_NAME = "takewon";

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export type Layout = {
  heading: string;
  paragraphs: string[];
  /** Words someone wrote, such as a comment, set apart from ours. */
  quote?: string;
  /** Text to copy exactly, such as a licence key: set apart in a fixed-width face. */
  code?: string;
  /** Linked lines, such as the items of a daily summary. */
  items?: { title: string; detail?: string; url: string }[];
  button?: { label: string; url: string };
  /**
   * Pictures of the person's own work, such as a moving preview of each clip, each linked
   * to where it is. Hosted images with alt text: a mail app that holds images back shows
   * the words instead.
   */
  pictures?: { src: string; alt: string; url: string }[];
  /** A signed line from a person, set under the button. Only in our own emails. */
  signoff?: { lines: string[]; name: string; role: string };
  footnote?: string;
  /** Why this person gets the email, shown above the footer with a link to change it. */
  reason?: string;
  settingsUrl?: string;
};

/** Takewon's violet, from takewon.com. Used for the mark, the button and links. */
const ACCENT = "#5b3df5";
const INK = "#0b0b12";
const SOFT = "#4f5260";
const MUTE = "#6b6e7c";
const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";

/** The motto, said exactly this way wherever it is used. */
export const MOTTO = "Your content, social media ready.";

/** Who makes Takewon, named where a company normally is: an email's footer. */
export const COMPANY = "Otaku Solutions";

/** Where the company is, as the law on marketing email (CAN-SPAM) asks every email to say. */
export const COMPANY_ADDRESS = "10521 West Zamora Ave, Los Angeles, CA 90002";

/**
 * The mark beside the name: a violet square with a play shape, drawn in HTML rather than
 * an image, so it shows even where a mail app holds images back.
 */
function mark(): string {
  return `<td style="width:28px;height:28px;background:${ACCENT};border-radius:8px;text-align:center;vertical-align:middle;color:#ffffff;font-size:12px;line-height:28px;font-family:${FONT};">&#9654;</td>`;
}

export function compose(subject: string, layout: Layout, branding: Branding): Composed {
  const { heading, paragraphs, quote, code, items, button, footnote, reason, settingsUrl } = layout;
  const ours = branding.appName === DEFAULT_APP_NAME;
  const pictures = (layout.pictures ?? []).slice(0, 3);
  const signoff = ours ? layout.signoff : undefined;
  const support = branding.supportEmail;
  const helpText = support ? `Questions? Reply to this email or write to ${support}.` : null;
  const text = [
    heading,
    "",
    ...paragraphs.flatMap((paragraph) => [paragraph, ""]),
    ...(quote ? [`"${quote}"`, ""] : []),
    ...(code ? [code, ""] : []),
    ...(items ?? []).flatMap((item) => [
      `- ${item.title}${item.detail ? `: ${item.detail}` : ""} (${item.url})`,
    ]),
    ...(items?.length ? [""] : []),
    ...(button ? [`${button.label}: ${button.url}`, ""] : []),
    ...(signoff
      ? [...signoff.lines.flatMap((line) => [line, ""]), signoff.name, signoff.role, ""]
      : []),
    ...(footnote ? [footnote, ""] : []),
    "--",
    ...(helpText ? [helpText] : []),
    ...(reason ? [reason] : []),
    ...(settingsUrl ? [`Notification settings: ${settingsUrl}`] : []),
    ...(ours
      ? [`${branding.appName}. ${MOTTO} Made by ${COMPANY}.`, COMPANY_ADDRESS]
      : [`Sent by ${branding.appName}.`]),
  ].join("\n");

  const p = (content: string, style = "") =>
    `<p style="margin:0 0 16px;font-size:15px;line-height:1.6;color:${SOFT};${style}">${content}</p>`;
  const link = (url: string, label: string) =>
    `<a href="${escapeHtml(url)}" style="color:${ACCENT};text-decoration:underline;">${escapeHtml(label)}</a>`;
  // The first line shows beside the subject in the inbox; without it, mail apps show
  // whatever text comes first, which would be the app's name.
  const preview = oneLine(paragraphs[0] ?? heading, 140);
  const html = [
    "<!doctype html>",
    '<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light"></head>',
    `<body style="margin:0;padding:0;background:#f4f4f7;font-family:${FONT};">`,
    `<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${escapeHtml(preview)}&#8203;</div>`,
    '<div style="max-width:560px;margin:0 auto;padding:32px 16px;">',
    // Header: the mark and the name.
    `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 20px 4px;"><tr>${ours ? mark() : ""}<td style="padding-left:${ours ? 10 : 0}px;font-size:17px;font-weight:700;letter-spacing:-0.01em;color:${INK};font-family:${FONT};">${escapeHtml(branding.appName)}</td></tr></table>`,
    // The card.
    '<div style="background:#ffffff;border-radius:16px;padding:32px;">',
    `<h1 style="margin:0 0 16px;font-size:22px;line-height:1.3;font-weight:700;letter-spacing:-0.01em;color:${INK};">${escapeHtml(heading)}</h1>`,
    ...paragraphs.map((paragraph) => p(escapeHtml(paragraph))),
    ...(quote
      ? [
          `<div style="margin:0 0 16px;padding:14px 16px;background:#f4f4f7;border-radius:10px;font-size:15px;line-height:1.6;color:${INK};white-space:pre-wrap;">${escapeHtml(quote)}</div>`,
        ]
      : []),
    ...(code
      ? [
          `<div style="margin:0 0 16px;padding:14px 16px;background:#f4f4f7;border-radius:10px;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:13px;line-height:1.5;color:${INK};word-break:break-all;">${escapeHtml(code)}</div>`,
        ]
      : []),
    ...(items?.length
      ? [
          '<table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="margin:0 0 8px;">',
          ...items.map(
            (item) =>
              `<tr><td style="padding:12px 0;border-top:1px solid #ebebf0;"><a href="${escapeHtml(item.url)}" style="font-size:15px;font-weight:600;color:${INK};text-decoration:none;">${escapeHtml(item.title)}</a>${item.detail ? `<div style="font-size:14px;line-height:1.5;color:${MUTE};margin-top:2px;">${escapeHtml(item.detail)}</div>` : ""}</td></tr>`,
          ),
          "</table>",
        ]
      : []),
    ...(pictures.length
      ? [
          '<table role="presentation" cellpadding="0" cellspacing="0" style="margin:8px 0 8px;"><tr>',
          ...pictures.map(
            (picture, index) =>
              `<td style="padding:0 ${index < pictures.length - 1 ? 10 : 0}px 0 0;vertical-align:top;"><a href="${escapeHtml(picture.url)}" style="text-decoration:none;"><img src="${escapeHtml(picture.src)}" width="150" alt="${escapeHtml(picture.alt)}" style="display:block;width:150px;max-width:100%;height:auto;border:0;border-radius:10px;background:#f4f4f7;color:${MUTE};font-size:13px;"></a></td>`,
          ),
          "</tr></table>",
        ]
      : []),
    ...(button
      ? [
          `<p style="margin:24px 0;"><a href="${escapeHtml(button.url)}" style="display:inline-block;background:${ACCENT};color:#ffffff;text-decoration:none;font-size:15px;font-weight:600;padding:12px 20px;border-radius:10px;">${escapeHtml(button.label)}</a></p>`,
          p(
            `If the button does not work, open this link: <a href="${escapeHtml(button.url)}" style="color:${ACCENT};word-break:break-all;">${escapeHtml(button.url)}</a>`,
            `font-size:13px;color:${MUTE};`,
          ),
        ]
      : []),
    ...(signoff
      ? [
          ...signoff.lines.map((line) => p(escapeHtml(line))),
          p(
            `<strong style="color:${INK};">${escapeHtml(signoff.name)}</strong><br>${escapeHtml(signoff.role)}`,
            "margin:0 0 16px;",
          ),
        ]
      : []),
    ...(footnote ? [p(escapeHtml(footnote), `font-size:13px;color:${MUTE};margin:0;`)] : []),
    "</div>",
    // Footer: why this came, where to change it, and who sent it.
    `<div style="padding:20px 4px 0;font-size:12px;line-height:1.6;color:${MUTE};">`,
    ...(reason || settingsUrl
      ? [
          `<p style="margin:0 0 8px;">${reason ? `${escapeHtml(reason)} ` : ""}${settingsUrl ? link(settingsUrl, "Change your notification settings") : ""}${UNSUBSCRIBE_SLOT}</p>`,
        ]
      : []),
    ...(support
      ? [
          `<p style="margin:0 0 8px;">Questions? Reply to this email or write to ${link(`mailto:${support}`, support)}.</p>`,
        ]
      : []),
    ours
      ? `<p style="margin:0;">${escapeHtml(branding.appName)}. ${escapeHtml(MOTTO)}<br>Made by ${escapeHtml(COMPANY)}, ${escapeHtml(COMPANY_ADDRESS)}.</p>`
      : `<p style="margin:0;">Sent by ${escapeHtml(branding.appName)}.</p>`,
    "</div>",
    "</div>",
    "</body></html>",
  ].join("");

  return {
    subject: oneLine(subject, 200),
    text,
    html,
    ...(support ? { replyTo: support } : {}),
  };
}

export function withUnsubscribe(email: Composed, url: string): Composed {
  const link = ` <a href="${escapeHtml(url)}" style="color:${MUTE};text-decoration:underline;">Unsubscribe</a>`;
  return {
    ...email,
    html: email.html.includes(UNSUBSCRIBE_SLOT)
      ? email.html.replace(UNSUBSCRIBE_SLOT, ` &middot;${link}`)
      : email.html.replace(
          "</body>",
          `<p style="text-align:center;font-size:12px;">${link}</p></body>`,
        ),
    text: `${email.text}\nUnsubscribe: ${url}`,
    headers: {
      ...email.headers,
      "List-Unsubscribe": `<${url}>`,
      "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
    },
  };
}
