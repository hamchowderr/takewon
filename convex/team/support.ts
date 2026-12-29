import { supportReplyEmail } from "@takewon/email";
import type { Ticket } from "convex-support-tickets";
import { ConvexError, v } from "convex/values";

import { components, internal } from "../_generated/api";
import { internalMutation, mutation, query } from "../_generated/server";
import { MANAGER_ROLES, requireMember, type TeamRole } from "../lib/authz";
import { getCaller } from "../lib/caller";
import { callerIsOperator, requireOperator } from "../lib/operator";
import { support } from "../lib/support";
import { isSupportCategory } from "../lib/supportCategories";
import {
  HELP_PATH,
  siteUrl,
  branding,
  signedIn,
  spend,
  ownTicket,
  tellOperator,
} from "../lib/supportTickets/common";
import { openRequest } from "../lib/supportTickets/open";
import {
  customerView,
  customerTicket,
  shownMessage,
  staffTicket,
  staffView,
} from "../lib/supportTickets/views";
import { queueEmail } from "../lib/emailQueue";

// Support tickets. Customers ask for help from the Get help page (/help) and see the
// answers there; whoever runs this copy (the operator, OPERATOR_EMAILS) answers from the
// Support page under Admin (/admin/support). The tickets themselves live in the
// convex-support-tickets component (packages/support-tickets); this file decides who
// may see and do what, and sends the emails. support@takewon.com stays a backup way in.

// ---------------------------------------------------------------------------------------
// The customer's side: the Get help page.

/** The address people can also write to (SUPPORT_EMAIL), shown as a backup on Get help. */
export const contact = query({
  args: {},
  returns: v.object({ email: v.union(v.null(), v.string()) }),
  handler: async () => ({ email: process.env.SUPPORT_EMAIL?.trim() || null }),
});

/** The caller's requests, the latest first. */
export const mine = query({
  args: {},
  returns: v.array(customerTicket),
  handler: async (ctx) => {
    const caller = await getCaller(ctx);
    if (!caller) return [];
    return (await support.listForRequester(ctx, caller._id)).map(customerView);
  },
});

/** How many of the caller's requests have an answer they haven't read, for the menu. */
export const unread = query({
  args: {},
  returns: v.number(),
  handler: async (ctx) => {
    const caller = await getCaller(ctx);
    if (!caller) return 0;
    return await support.customerUnread(ctx, caller._id);
  },
});

/** One of the caller's requests and its messages. Never shows support's private notes. */
export const conversation = query({
  args: { ticketId: v.string() },
  returns: v.union(v.null(), v.object({ ticket: customerTicket, messages: v.array(shownMessage) })),
  handler: async (ctx, args) => {
    const caller = await getCaller(ctx);
    if (!caller) return null;
    const found = await support.get(ctx, args.ticketId).catch(() => null);
    if (!found || found.ticket.requesterId !== caller._id) return null;
    return {
      ticket: customerView(found.ticket),
      messages: found.messages.map((m) => ({
        id: m._id,
        at: m._creationTime,
        from: m.from,
        authorName: m.from === "staff" ? "Support" : m.authorName,
        body: m.body,
        private: false,
      })),
    };
  },
});

const opened = v.object({ ticketId: v.string(), number: v.number(), address: v.string() });

/**
 * Whether the caller may report a problem for this team: its owners and admins only.
 * Anyone on the team may ask an ordinary question.
 */
export const canReportProblem = query({
  args: { organizationId: v.string() },
  returns: v.boolean(),
  handler: async (ctx, args) => {
    const caller = await getCaller(ctx);
    if (!caller) return false;
    const role = (await ctx.runQuery(components.betterAuth.members.roleFor, {
      userId: caller._id,
      organizationId: args.organizationId,
    })) as TeamRole | null;
    return role !== null && MANAGER_ROLES.includes(role);
  },
});

/**
 * Asks for help, from the Get Help form or from the assistant in chat on the person's
 * behalf (`via: "assistant"`, after they said yes to it on the assistant's card).
 */
export const open = mutation({
  args: {
    organizationId: v.string(),
    subject: v.string(),
    body: v.string(),
    category: v.optional(v.string()),
    via: v.optional(v.literal("assistant")),
    page: v.optional(v.string()),
    browser: v.optional(v.string()),
    /** From Report a problem, which only a team's owners and admins may use. */
    problem: v.optional(v.boolean()),
  },
  returns: opened,
  handler: async (ctx, args) => {
    await requireMember(ctx, args.organizationId, args.problem ? MANAGER_ROLES : undefined);
    const caller = await signedIn(ctx);
    return await openRequest(ctx, caller, args);
  },
});

/** The same for an AI app over MCP, as the person who connected it. */
export const openAs = internalMutation({
  args: {
    organizationId: v.string(),
    userId: v.string(),
    subject: v.string(),
    body: v.string(),
    category: v.optional(v.string()),
  },
  returns: opened,
  handler: async (ctx, { userId, ...args }) => {
    const [role, person] = await Promise.all([
      ctx.runQuery(components.betterAuth.members.roleFor, {
        userId,
        organizationId: args.organizationId,
      }),
      ctx.runQuery(components.betterAuth.members.contact, { userId }),
    ]);
    if (!role || !person) {
      throw new ConvexError({ code: "forbidden", message: "You are not on this team." });
    }
    return await openRequest(ctx, { _id: userId, ...person }, { ...args, via: "mcp" });
  },
});

/** Writes again on one of the caller's requests. Writing on a closed one opens it again. */
export const reply = mutation({
  args: { ticketId: v.string(), body: v.string() },
  returns: v.null(),
  handler: async (ctx, args) => {
    const { caller, found } = await ownTicket(ctx, args.ticketId);
    await spend(ctx, caller._id);
    await support.reply(ctx, {
      ticketId: args.ticketId,
      from: "customer",
      author: { id: caller._id, name: caller.name || caller.email },
      body: args.body,
    });
    await tellOperator(ctx, {
      kind: "message",
      ticket: found.ticket,
      from: found.ticket.requesterName,
      body: args.body,
    });
    return null;
  },
});

/** The caller says their question is answered. */
export const close = mutation({
  args: { ticketId: v.string() },
  returns: v.null(),
  handler: async (ctx, args) => {
    await ownTicket(ctx, args.ticketId);
    await support.close(ctx, args.ticketId, "customer");
    return null;
  },
});

/** The caller has read the request's latest answer. */
export const markRead = mutation({
  args: { ticketId: v.string() },
  returns: v.null(),
  handler: async (ctx, args) => {
    const caller = await getCaller(ctx);
    if (!caller) return null;
    const found = await support.get(ctx, args.ticketId).catch(() => null);
    if (!found || found.ticket.requesterId !== caller._id || !found.ticket.customerUnread) {
      return null;
    }
    await support.markRead(ctx, args.ticketId, "customer");
    return null;
  },
});

// ---------------------------------------------------------------------------------------
// The operator's side: the Support page under Admin.

/**
 * Open or closed requests, the latest first, with how many are open and unread and how
 * many are open in each category. With `category`, only that category's.
 */
export const inbox = query({
  args: {
    status: v.union(v.literal("open"), v.literal("closed")),
    category: v.optional(v.string()),
  },
  returns: v.object({
    tickets: v.array(staffTicket),
    counts: v.object({
      open: v.number(),
      unread: v.number(),
      byCategory: v.array(v.object({ category: v.string(), open: v.number() })),
    }),
  }),
  handler: async (ctx, args) => {
    await requireOperator(ctx);
    const [tickets, counts] = await Promise.all([
      support.listByStatus(ctx, args.status, { category: args.category }),
      support.staffCounts(ctx),
    ]);
    return { tickets: tickets.map(staffView), counts };
  },
});

/** Files a request under another category. Only sorts the inbox; nobody is told. */
export const setCategory = mutation({
  args: { ticketId: v.string(), category: v.string() },
  returns: v.null(),
  handler: async (ctx, args) => {
    await requireOperator(ctx);
    if (!isSupportCategory(args.category)) {
      throw new ConvexError({ code: "invalid", message: "That category isn't on the list." });
    }
    await support.setCategory(ctx, args.ticketId, args.category);
    return null;
  },
});

/** How many open requests support hasn't read, beside Support in the menu. 0 for others. */
export const staffUnread = query({
  args: {},
  returns: v.number(),
  handler: async (ctx) => {
    if (!callerIsOperator(await getCaller(ctx))) return 0;
    return (await support.staffCounts(ctx)).unread;
  },
});

/** One request with everything: private notes and what was kept when it was opened. */
export const staffConversation = query({
  args: { ticketId: v.string() },
  returns: v.union(
    v.null(),
    v.object({
      ticket: staffTicket,
      context: v.record(v.string(), v.string()),
      messages: v.array(shownMessage),
    }),
  ),
  handler: async (ctx, args) => {
    await requireOperator(ctx);
    const found = await support.get(ctx, args.ticketId, { withPrivate: true }).catch(() => null);
    if (!found) return null;
    return {
      ticket: staffView(found.ticket),
      context: found.ticket.context ?? {},
      messages: found.messages.map((m) => ({
        id: m._id,
        at: m._creationTime,
        from: m.from,
        authorName: m.authorName,
        body: m.body,
        private: m.private,
      })),
    };
  },
});

/**
 * Answers a request, or adds a private note. An answer is emailed to the person with a
 * link back here; a note is for support only and sends nothing.
 */
export const answer = mutation({
  args: { ticketId: v.string(), body: v.string(), private: v.optional(v.boolean()) },
  returns: v.null(),
  handler: async (ctx, args) => {
    const caller = await requireOperator(ctx);
    const found = await support.get(ctx, args.ticketId).catch(() => null);
    if (!found) throw new ConvexError({ code: "not_found", message: "That request is gone." });
    await support.reply(ctx, {
      ticketId: args.ticketId,
      from: "staff",
      author: { id: caller._id, name: caller.name || "Support" },
      body: args.body,
      private: args.private ?? false,
    });
    await support.markRead(ctx, args.ticketId, "staff");
    if (!args.private) {
      const { ticket } = found;
      await queueEmail(ctx, internal.team.email.send, {
        to: ticket.requesterEmail,
        ...supportReplyEmail(
          {
            name: ticket.requesterName.split(" ")[0],
            number: ticket.number,
            subject: ticket.subject,
            from: `${branding().appName} support`,
            reply: args.body,
            ticketUrl: siteUrl(`${HELP_PATH}?ticket=${ticket._id}`),
          },
          branding(),
        ),
      });
    }
    return null;
  },
});

/** Closes a request, or opens it again. */
export const setStatus = mutation({
  args: { ticketId: v.string(), status: v.union(v.literal("open"), v.literal("closed")) },
  returns: v.null(),
  handler: async (ctx, args) => {
    await requireOperator(ctx);
    if (args.status === "closed") await support.close(ctx, args.ticketId, "staff");
    else await support.reopen(ctx, args.ticketId, "staff");
    return null;
  },
});

/** Support has read the request. */
export const staffMarkRead = mutation({
  args: { ticketId: v.string() },
  returns: v.null(),
  handler: async (ctx, args) => {
    await requireOperator(ctx);
    await support.markRead(ctx, args.ticketId, "staff");
    return null;
  },
});

// ---------------------------------------------------------------------------------------
// Sending a request to the Factory, which files it as a bead, fixes it in a pull request
// and reports back (factory.ts). Takewon's repository is public, so what the Factory
// may show in a pull request is the summary below, which the platform admin writes or
// checks: never the customer's name, email or team.

/** Why a summary isn't safe to show in public, or null when it is. */
export function unsafeSummary(
  summary: string,
  ticket: Pick<Ticket, "requesterName" | "requesterEmail" | "context">,
): string | null {
  const text = summary.toLowerCase();
  if (/[^\s@]+@[^\s@]+\.[^\s@]+/.test(summary)) {
    return "Take the email address out: the summary can end up in a public pull request.";
  }
  if (/https?:\/\//i.test(summary)) {
    return "Take the link out: the summary can end up in a public pull request.";
  }
  const names = [
    ticket.requesterName,
    ...ticket.requesterName.split(/\s+/),
    ticket.requesterEmail.split("@")[0],
    ticket.context?.team,
  ];
  for (const name of names) {
    const each = name?.trim().toLowerCase();
    if (each && each.length >= 3 && text.includes(each)) {
      return "Take the customer's or team's name out: the summary can end up in a public pull request.";
    }
  }
  return null;
}

/**
 * Sends a request to the Factory with a short public-safe summary the platform admin
 * wrote or checked, or changes the summary of one already sent. Platform admins only.
 */
export const sendToFactory = mutation({
  args: { ticketId: v.string(), summary: v.string() },
  returns: v.null(),
  handler: async (ctx, args) => {
    const caller = await requireOperator(ctx);
    const found = await support.get(ctx, args.ticketId).catch(() => null);
    if (!found) throw new ConvexError({ code: "not_found", message: "That request is gone." });
    const summary = args.summary.trim();
    const problem = unsafeSummary(summary, found.ticket);
    if (problem) throw new ConvexError({ code: "invalid", message: problem });
    await support.handOff(ctx, {
      ticketId: args.ticketId,
      summary,
      by: { id: caller._id, name: caller.name || "Platform admin" },
    });
    return null;
  },
});
