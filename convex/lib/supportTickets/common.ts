import { supportTicketEmail, DEFAULT_APP_NAME } from "@takewon/email";
import type { Ticket } from "convex-support-tickets";
import { ConvexError } from "convex/values";
import { internal } from "../../_generated/api";
import { type MutationCtx } from "../../_generated/server";
import { type Caller, getCaller } from "../caller";
import { limiter, waitLabel } from "../limits";
import { operatorEmails } from "../operator";
import { support } from "../support";
import { queueEmail } from "../emailQueue";

export const HELP_PATH = "/help";
const ADMIN_PATH = "/admin/support";

export function siteUrl(path: string): string {
  return `${(process.env.SITE_URL ?? "").replace(/\/+$/, "")}${path}`;
}

export const branding = () => ({
  appName: process.env.EMAIL_FROM_NAME?.trim() || DEFAULT_APP_NAME,
});

export async function signedIn(ctx: Parameters<typeof getCaller>[0]): Promise<Caller> {
  const caller = await getCaller(ctx);
  if (!caller) throw new ConvexError({ code: "unauthenticated", message: "Sign in first." });
  return caller;
}

export async function spend(ctx: MutationCtx, userId: string) {
  const status = await limiter.limit(ctx, "supportMessage", { key: userId });
  if (!status.ok) {
    throw new ConvexError({
      code: "rate_limited",
      message: `That's a lot of messages at once. Try again ${waitLabel(status.retryAfter)}.`,
    });
  }
}

/** The caller's own ticket, or "not found": nobody learns whether someone else's exists. */
export async function ownTicket(ctx: Parameters<typeof getCaller>[0], ticketId: string) {
  const caller = await signedIn(ctx);
  const found = await support.get(ctx, ticketId).catch(() => null);
  if (!found || found.ticket.requesterId !== caller._id) {
    throw new ConvexError({ code: "not_found", message: "That request is gone." });
  }
  return { caller, found };
}

/** Emails the operator about a new request or a new message on one. */
export async function tellOperator(
  ctx: MutationCtx,
  args: { kind: "new" | "message"; ticket: Ticket; from: string; body: string },
) {
  const message = supportTicketEmail(
    {
      kind: args.kind,
      number: args.ticket.number,
      subject: args.ticket.subject,
      from: args.from,
      teamName: args.ticket.context?.team,
      body: args.body,
      ticketUrl: siteUrl(`${ADMIN_PATH}?ticket=${args.ticket._id}`),
    },
    branding(),
  );
  for (const to of operatorEmails()) {
    await queueEmail(ctx, internal.team.email.send, { to, ...message });
  }
}
