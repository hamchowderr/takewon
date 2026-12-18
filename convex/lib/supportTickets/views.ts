import type { Ticket } from "convex-support-tickets";
import { v } from "convex/values";

/** What a customer sees of a ticket in their list: no notes, no context. */
export function customerView(ticket: Ticket) {
  return {
    id: ticket._id,
    number: ticket.number,
    subject: ticket.subject,
    status: ticket.status,
    preview: ticket.preview,
    lastMessageAt: ticket.lastMessageAt,
    answered: ticket.lastPublicFrom === "staff",
    unread: ticket.customerUnread,
    category: ticket.category ?? null,
    via: ticket.via ?? null,
    // The Factory reported the problem fixed (see factory.ts).
    fixed: ticket.handoffStatus === "fixed",
  };
}

export const customerTicket = v.object({
  id: v.string(),
  number: v.number(),
  subject: v.string(),
  status: v.union(v.literal("open"), v.literal("closed")),
  preview: v.string(),
  lastMessageAt: v.number(),
  answered: v.boolean(),
  unread: v.boolean(),
  category: v.union(v.null(), v.string()),
  via: v.union(v.null(), v.string()),
  fixed: v.boolean(),
});

export const shownMessage = v.object({
  id: v.string(),
  at: v.number(),
  from: v.union(v.literal("customer"), v.literal("staff")),
  authorName: v.string(),
  body: v.string(),
  private: v.boolean(),
});

export const staffTicket = v.object({
  id: v.string(),
  number: v.number(),
  subject: v.string(),
  status: v.union(v.literal("open"), v.literal("closed")),
  requesterName: v.string(),
  requesterEmail: v.string(),
  team: v.union(v.null(), v.string()),
  preview: v.string(),
  lastMessageAt: v.number(),
  waitingOnUs: v.boolean(),
  unread: v.boolean(),
  category: v.union(v.null(), v.string()),
  via: v.union(v.null(), v.string()),
  factory: v.union(
    v.null(),
    v.object({
      status: v.union(v.literal("sent"), v.literal("fixed")),
      summary: v.string(),
      sentAt: v.number(),
      sentByName: v.string(),
      beadId: v.union(v.null(), v.string()),
      reason: v.union(v.null(), v.string()),
      fixedAt: v.union(v.null(), v.number()),
    }),
  ),
});

/** Where a request stands with the Factory, for the platform admin. */
function factoryView(ticket: Ticket) {
  if (!ticket.handoffStatus || !ticket.handoff) return null;
  return {
    status: ticket.handoffStatus,
    summary: ticket.handoff.summary,
    sentAt: ticket.handoff.sentAt,
    sentByName: ticket.handoff.sentByName,
    beadId: ticket.handoff.workId ?? null,
    reason: ticket.handoff.reason ?? null,
    fixedAt: ticket.handoff.fixedAt ?? null,
  };
}

export function staffView(ticket: Ticket) {
  return {
    id: ticket._id,
    number: ticket.number,
    subject: ticket.subject,
    status: ticket.status,
    requesterName: ticket.requesterName,
    requesterEmail: ticket.requesterEmail,
    team: ticket.context?.team ?? null,
    preview: ticket.preview,
    lastMessageAt: ticket.lastMessageAt,
    waitingOnUs: ticket.status === "open" && ticket.lastPublicFrom === "customer",
    unread: ticket.staffUnread,
    category: ticket.category ?? null,
    via: ticket.via ?? null,
    factory: factoryView(ticket),
  };
}
