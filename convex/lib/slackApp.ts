// The dashboard's own Slack app, when whoever runs it has set one up (SLACK_CLIENT_ID,
// SLACK_CLIENT_SECRET and SLACK_SIGNING_SECRET). Teams then add it to their workspace
// with Slack's own "Add to Slack" screen, and nobody pastes a token. Without it, a team
// makes its own app from Settings and pastes its token and signing secret, as before.

import type { Doc } from "../_generated/dataModel";
import { decryptSecret } from "./crypto";

/** What the bot may do in a workspace. The app manifest lists the same. */
export const SLACK_BOT_SCOPES = [
  // Being tagged, and the messages around it, in channels and DMs.
  "app_mentions:read",
  "channels:history",
  "groups:history",
  "im:history",
  "im:read",
  "im:write",
  // Answering, and posting review activity to the channel the team picks.
  "chat:write",
  "channels:read",
  "groups:read",
  "channels:join",
  "reactions:write",
  // Telling who wrote: their email address is how the dashboard knows them.
  "users:read",
  "users:read.email",
  // Turning away workspaces on Slack's free plan, as Slack asks of automation apps.
  "team.billing:read",
  // Saving a video someone sends the app, straight to the team's storage.
  "files:read",
  // Sending a clip or picture the agent made, so it plays right in the channel.
  "files:write",
] as const;

/** Whether this dashboard has its own Slack app for teams to add. */
export function slackAppReady(): boolean {
  return Boolean(
    process.env.SLACK_CLIENT_ID?.trim() &&
    process.env.SLACK_CLIENT_SECRET?.trim() &&
    process.env.SLACK_SIGNING_SECRET?.trim(),
  );
}

/**
 * The signing secret a workspace's requests are checked with: the team's own app's, or
 * the dashboard's app's for a workspace that added that one (saved with an empty secret).
 */
export async function signingSecretOf(
  connection: Pick<Doc<"slackConnections">, "signingSecretCipher">,
): Promise<string> {
  if (connection.signingSecretCipher) return await decryptSecret(connection.signingSecretCipher);
  return process.env.SLACK_SIGNING_SECRET?.trim() ?? "";
}

/** Where Slack sends people back to after they add the app or sign in with Slack. */
export function slackRedirectUri(): string {
  return `${(process.env.CONVEX_SITE_URL ?? "").replace(/\/+$/, "")}/slack/callback`;
}

/** Slack's sign-in pages. SLACK_OAUTH_URL points them at a stand-in in tests. */
export function slackOAuthBase(): string {
  return (process.env.SLACK_OAUTH_URL || "https://slack.com").replace(/\/+$/, "");
}

/** Back to the Slack page in Settings, saying how it went. */
export function slackSettingsUrl(result: string): string {
  const site = (process.env.SITE_URL ?? "").replace(/\/+$/, "");
  return `${site}/settings/integrations/slack?slack=${encodeURIComponent(result)}`;
}
