// The page a chat app's reply links to when it does not know who wrote: it signs them in
// here, then links their account on that app (Slack, Discord, Telegram or Microsoft) in
// one go, with that app's own sign-in. Nobody copies a code. See src/app/(app)/link.

/** Where someone connects their account on a chat app. `organizationId`: the team, when known. */
export function connectPageUrl(
  app: "slack" | "discord" | "telegram" | "teams",
  organizationId?: string | null,
): string {
  const site = (process.env.SITE_URL ?? "").replace(/\/+$/, "");
  const team = organizationId ? `?team=${encodeURIComponent(organizationId)}` : "";
  return `${site}/link/${app}${team}`;
}
