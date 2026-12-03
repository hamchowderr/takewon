/**
 * Headers every page and route answers with (next.config.ts).
 *
 * - No other site may show the dashboard in a frame, so a page can't be laid over it to
 *   trick someone into pressing Approve or Delete.
 * - Browsers keep to https once they have been here, never guess a file's type, and send
 *   only the site's address (never the path, which can hold a share link's token) to
 *   other sites.
 * - Pages may use the microphone (speaking to the agent) and nothing else of the device.
 */
export const SECURITY_HEADERS: { key: string; value: string }[] = [
  { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" },
  {
    key: "Permissions-Policy",
    value: "camera=(), geolocation=(), payment=(), usb=(), microphone=(self)",
  },
];

/**
 * Where the chat apps show the upload page the agent sends (/upload/<token>) inside
 * themselves: Slack's Work Object panel, a Teams dialog, and a Telegram Mini App in
 * Telegram Web. (Discord shows its own page, /discord-activity, below.) Slack needs all four
 * of its origins or the panel stays blank (docs.slack.dev, Work Objects embeds).
 */
export const CHAT_APP_FRAME_ANCESTORS = [
  "'self'",
  "https://*.slack.com",
  "https://*.slack-gov.com",
  "https://*.slack-mcps.com",
  "https://slack-mcps-host.com",
  "https://teams.microsoft.com",
  "https://*.teams.microsoft.com",
  "https://*.cloud.microsoft",
  "https://*.office.com",
  "https://teams.live.com",
  "https://web.telegram.org",
];

/**
 * The upload page's headers: the same as every page, except that the chat apps above may
 * frame it. It has no buttons that change anything but the file being sent.
 */
export const UPLOAD_PAGE_HEADERS: { key: string; value: string }[] = SECURITY_HEADERS.filter(
  (header) => header.key !== "X-Frame-Options",
).map((header) =>
  header.key === "Content-Security-Policy"
    ? { key: header.key, value: `frame-ancestors ${CHAT_APP_FRAME_ANCESTORS.join(" ")}` }
    : header,
);

/**
 * Discord shows the Activity (/discord-activity) from <app id>.discordsays.com inside
 * discord.com and its apps.
 */
export const DISCORD_FRAME_ANCESTORS = [
  "'self'",
  "https://discord.com",
  "https://*.discord.com",
  "https://*.discordsays.com",
];

/** The Discord Activity's headers: as every page, but Discord may frame it. */
export const DISCORD_ACTIVITY_HEADERS: { key: string; value: string }[] = SECURITY_HEADERS.filter(
  (header) => header.key !== "X-Frame-Options",
).map((header) =>
  header.key === "Content-Security-Policy"
    ? { key: header.key, value: `frame-ancestors ${DISCORD_FRAME_ANCESTORS.join(" ")}` }
    : header,
);
