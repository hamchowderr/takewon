// Slack signs every request it sends with the app's signing secret. This checks one with
// the Chat SDK's own verifier (Web Crypto, so it runs in Convex's default runtime).

import { verifySlackSignature } from "@chat-adapter/slack/webhook";

/** Slack refuses requests older than this, and so do we. */
export const TOLERANCE_S = 5 * 60;

/** Whether a request came from Slack, signed with this secret, recently. */
export async function slackSigned(
  secret: string,
  request: { body: string; timestamp: string; signature: string; now: number },
): Promise<boolean> {
  try {
    await verifySlackSignature(
      request.body,
      { "x-slack-request-timestamp": request.timestamp, "x-slack-signature": request.signature },
      { signingSecret: secret, maxSkewSeconds: TOLERANCE_S, now: () => request.now },
    );
    return true;
  } catch {
    return false;
  }
}
