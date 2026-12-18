import type { ActionChannelHandler } from "@mastra/core/channels";

import { postToDashboard } from "./dashboard-site";

/**
 * Approve and Send back on an alert the dashboard sent someone in Discord. Discord only
 * delivers button presses over the Gateway this server keeps open, so the press lands
 * here and is handed straight to the dashboard, which checks who pressed it and decides
 * the approval as them. Slack presses go to the dashboard directly; Telegram has its own.
 *
 * Every other button (the agent's own tool approvals) goes on to the default handler.
 */

/** Our alert buttons' action ids. Kept in step with convex/lib/chatAlerts/chatFormats.ts. */
const PREFIX = "takewon_alert_";

export type PressAnswer = { ok: boolean; message: string };

type Ask = (body: Record<string, string>) => Promise<PressAnswer | null>;

const askDashboard: Ask = (body) =>
  postToDashboard<PressAnswer>(
    "/discord/alert-action",
    body,
    "[alerts] could not reach the dashboard",
  );

let ask: Ask = askDashboard;

/** For tests: answer the dashboard's side without a deployment. Pass nothing to undo. */
export function useAlertButtonsDashboardForTests(answer?: Ask): void {
  ask = answer ?? askDashboard;
}

export const onAlertButton: ActionChannelHandler = async (event, defaultHandler) => {
  const decision = event.actionId.startsWith(PREFIX) ? event.actionId.slice(PREFIX.length) : null;
  if (!decision || !event.threadId.startsWith("discord:")) {
    await defaultHandler();
    return;
  }
  if (event.user.isBot || !event.value) return;
  const answer = await ask({
    runStepId: event.value,
    discordUserId: event.user.userId,
    decision,
  });
  // When it worked the dashboard edits the message itself to say so.
  if (answer?.ok) return;
  await event.thread?.post(
    answer?.message ?? "I can't reach the dashboard right now. Try again in a minute.",
  );
};
