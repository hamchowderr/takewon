import {
  checkKey,
  DEFAULT_APP_NAME,
  failureText,
  isEmailAddress,
  sendEmail,
  senderProblem,
  withUnsubscribe,
  type Composed,
  type SendResult,
} from "@takewon/email";
import { v, type ObjectType } from "convex/values";
import { internal } from "../../_generated/api";
import { type ActionCtx } from "../../_generated/server";
import { decryptSecret, encryptSecret } from "../crypto";
import { unsubscribeToken, unsubscribeUrl, type UnsubscribeScope } from "../unsubscribe";

export const outcome = v.union(
  v.object({ ok: v.literal(true) }),
  v.object({ ok: v.literal(false), detail: v.string() }),
);

export type Sending = { apiKey: string; fromEmail: string; fromName: string; saved: boolean };

export function fromEnvironment(): Omit<Sending, "saved"> | null {
  const apiKey = process.env.TOSEND_API_KEY?.trim();
  const fromEmail = process.env.EMAIL_FROM?.trim();
  if (!apiKey || !fromEmail) return null;
  return { apiKey, fromEmail, fromName: process.env.EMAIL_FROM_NAME?.trim() || DEFAULT_APP_NAME };
}

/** Only for tests: points the app at a stand-in for toSend. */
export const apiBase = () => process.env.TOSEND_API_URL?.trim() || undefined;

/** Where a link in an email goes, on this dashboard's own address. */
export function siteUrl(path: string): string {
  return `${(process.env.SITE_URL ?? "").replace(/\/+$/, "")}${path}`;
}

export const SETTINGS_PATH = "/settings/notifications";

export async function loadSending(ctx: ActionCtx): Promise<Sending | null> {
  const environment = fromEnvironment();
  if (environment) return { ...environment, saved: false };
  const row = await ctx.runQuery(internal.team.email.saved, {});
  if (!row) return null;
  return {
    apiKey: await decryptSecret(row.apiKeyCipher),
    fromEmail: row.fromEmail,
    fromName: row.fromName ?? DEFAULT_APP_NAME,
    saved: true,
  };
}

/** An email people can opt out of, with its one-click unsubscribe for this person. */
export async function optOut(
  email: Composed,
  userId: string,
  organizationId: string,
  scope: UnsubscribeScope,
): Promise<Composed> {
  if (!process.env.CONVEX_SITE_URL || !process.env.BETTER_AUTH_SECRET) return email;
  const token = await unsubscribeToken({ userId, organizationId, scope });
  return withUnsubscribe(email, unsubscribeUrl(token));
}

/** Sends, and keeps the saved connection's state in step so Settings can say what is wrong. */
export async function deliver(
  ctx: ActionCtx,
  sending: Sending,
  message: {
    to: string;
    subject: string;
    text: string;
    html: string;
    headers?: Record<string, string>;
    replyTo?: string;
  },
): Promise<SendResult> {
  const result = await sendEmail(
    sending.apiKey,
    { email: sending.fromEmail, name: sending.fromName },
    message,
    { timeoutMs: 20_000, baseUrl: apiBase() },
  );
  if (!result.ok) console.error(`Email "${message.subject}" was not sent: ${result.detail}`);
  // A busy moment or one refused address says nothing about the setup.
  const lasting = !result.ok && ["unauthorized", "billing", "domain"].includes(result.reason);
  if (sending.saved && (result.ok || lasting)) {
    await ctx.runMutation(internal.team.email.recordOutcome, {
      error: result.ok ? null : failureText(result.reason, result.detail),
    });
  }
  return result;
}

export const connectArgs = {
  organizationId: v.string(),
  apiKey: v.string(),
  fromEmail: v.string(),
  fromName: v.string(),
};

export async function connectSending(ctx: ActionCtx, args: ObjectType<typeof connectArgs>) {
  const { userId, saved } = await ctx.runQuery(internal.team.email.authorize, {
    organizationId: args.organizationId,
  });
  const fromEmail = args.fromEmail.trim().toLowerCase();
  const fromName = args.fromName.trim().slice(0, 60);
  if (!isEmailAddress(fromEmail)) {
    return {
      ok: false as const,
      detail: "Enter one email address, such as alerts@yourdomain.com.",
    };
  }
  const typed = args.apiKey.trim();
  const apiKey = typed || (saved ? await decryptSecret(saved.apiKeyCipher) : "");
  if (!apiKey) return { ok: false as const, detail: "Enter your toSend API key." };

  const check = await checkKey(apiKey, {
    timeoutMs: 15_000,
    baseUrl: apiBase(),
  });
  if (!check.ok) {
    return {
      ok: false as const,
      detail:
        check.reason === "unauthorized"
          ? "toSend did not accept this API key. Copy a sending key from your toSend dashboard."
          : "toSend could not be reached. Try again in a minute.",
    };
  }
  const problem = senderProblem(fromEmail, check.domains);
  if (problem) return { ok: false as const, detail: problem };

  await ctx.runMutation(internal.team.email.save, {
    organizationId: args.organizationId,
    apiKeyCipher: typed ? await encryptSecret(apiKey) : saved!.apiKeyCipher,
    apiKeyHint: apiKey.slice(-4),
    fromEmail,
    fromName: fromName || undefined,
    createdBy: userId,
  });
  return { ok: true as const };
}
