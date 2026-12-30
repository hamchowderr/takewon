import {
  failureText,
  digestEmail,
  testEmail,
  trialEndedEmail,
  trialEndingEmail,
  welcomeEmail,
  betaInviteEmail,
  betaCheckInEmail,
  licenceKeyEmail,
} from "@takewon/email";
import { vOnCompleteArgs } from "@convex-dev/workpool";
import { ConvexError, v } from "convex/values";
import { components, internal } from "../_generated/api";
import {
  action,
  internalAction,
  internalMutation,
  internalQuery,
  mutation,
  query,
  type QueryCtx,
} from "../_generated/server";
import { MANAGER_ROLES, requireMember } from "../lib/authz";
import { getEdition } from "../lib/edition";
import { isFor } from "../lib/alerts";
import { noteProblem } from "../lib/news";
import { buyUrl, trialsOn } from "../lib/trial";
import { readUnsubscribeToken } from "../lib/unsubscribe";
import {
  alertHref,
  emailsRightAway,
  NOTIFICATION_KINDS,
  preferenceOf,
  wants,
} from "../lib/notifications";
import { emailBranding } from "../lib/emailBranding";
import { alertEmail } from "../lib/alertEmail";
import { digestForArgs, digestForPerson } from "../lib/emailSending/digest";
import {
  outcome,
  fromEnvironment,
  siteUrl,
  SETTINGS_PATH,
  loadSending,
  optOut,
  deliver,
  connectArgs,
  connectSending,
} from "../lib/emailSending/sending";
import { getArgs, emailSettings } from "../lib/emailSending/settings";
import { sendTrialTipArgs, sendTrialTipEmail } from "../lib/emailSending/trial";

// Email goes out through toSend (https://tosend.com). There is one sending account for
// the whole dashboard, because sign-in emails are sent before anyone is on a team. It is
// set once: in Settings (kept in `emailConnections`, key encrypted), or by whoever runs
// the deployment with TOSEND_API_KEY and EMAIL_FROM, which win when both are present.

/** Whether email is set up at all. Public: the sign-in page asks before offering a reset. */
export const status = query({
  args: {},
  returns: v.object({ configured: v.boolean() }),
  handler: async (ctx) => ({ configured: await emailConfigured(ctx) }),
});

/** Whether the dashboard can send email: set by whoever runs it, or saved in Settings. */
export async function emailConfigured(ctx: QueryCtx): Promise<boolean> {
  if (fromEnvironment()) return true;
  return (await ctx.db.query("emailConnections").first()) !== null;
}

/**
 * How email is set up, for the Settings page. Which emails each member gets is in their
 * notification settings (convex/team/notifications.ts).
 */
export const get = query({
  args: getArgs,
  handler: (ctx, args) => emailSettings(ctx, args),
});

/**
 * Checks a toSend key and sending address and, when both are good, saves them with the
 * key encrypted. Leaving the key empty keeps the saved one. Owners and admins only.
 */
export const connect = action({
  args: connectArgs,
  returns: outcome,
  handler: (ctx, args) => connectSending(ctx, args),
});

/** Sends a test email to the person asking. Owners and admins only. */
export const sendTest = action({
  args: { organizationId: v.string() },
  returns: outcome,
  handler: async (ctx, args) => {
    const { userId } = await ctx.runQuery(internal.team.email.authorizeTest, {
      organizationId: args.organizationId,
    });
    const sending = await loadSending(ctx);
    if (!sending) return { ok: false as const, detail: "Email is not set up yet." };
    const [me, team] = await Promise.all([
      ctx.runQuery(components.betterAuth.members.contact, { userId }),
      ctx.runQuery(components.betterAuth.members.contactsFor, {
        organizationId: args.organizationId,
      }),
    ]);
    if (!me) return { ok: false as const, detail: "Your account has no email address." };
    const result = await deliver(ctx, sending, {
      to: me.email,
      ...testEmail({ teamName: team.teamName ?? undefined }, emailBranding(sending.fromName)),
    });
    return result.ok
      ? { ok: true as const }
      : { ok: false as const, detail: failureText(result.reason, result.detail) };
  },
});

/** Forgets the saved toSend account. Email stops until one is saved again. */
export const remove = mutation({
  args: { organizationId: v.string() },
  handler: async (ctx, args) => {
    await requireMember(ctx, args.organizationId, MANAGER_ROLES);
    const saved = await ctx.db.query("emailConnections").first();
    if (!saved || saved.organizationId !== args.organizationId) return;
    await ctx.db.delete(saved._id);
  },
});

// Internal: only reachable from the actions above, the runner and sign-in.

/**
 * Logs an email that crashed, timed out or was stopped on its way (lib/emailQueue.ts). One
 * that toSend refused is logged where it is sent (deliver). Never sent again: a second try
 * could send it twice.
 */
export const sent = internalMutation({
  args: vOnCompleteArgs(v.object({ email: v.string() })),
  handler: async (_ctx, { context, result }) => {
    if (result.kind === "failed") {
      console.error(`Email ${context.email} failed and was not sent again: ${result.error}`);
    } else if (result.kind === "canceled") {
      console.warn(`Email ${context.email} was stopped before it was sent.`);
    }
  },
});

/** Sends one email. Does nothing, quietly, when email is not set up. */
export const send = internalAction({
  args: {
    to: v.string(),
    subject: v.string(),
    text: v.string(),
    html: v.string(),
    replyTo: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const sending = await loadSending(ctx);
    if (!sending) {
      console.warn(`Email is not set up, so "${args.subject}" was not sent.`);
      return;
    }
    await deliver(ctx, sending, args);
  },
});

/**
 * Emails an alert straight away to the members it is for who want that kind by email.
 * Members who chose a daily summary get it in that instead (`sendDigest`), except for
 * approvals waiting, which have a deadline.
 */
export const sendAlert = internalAction({
  args: { alertId: v.id("alerts") },
  handler: async (ctx, args) => {
    const sending = await loadSending(ctx);
    if (!sending) return;
    const found = await ctx.runQuery(internal.team.email.alertRecipients, {
      alertId: args.alertId,
    });
    if (!found || found.recipients.length === 0) return;
    const { alert } = found;
    const link = siteUrl(alertHref(alert));
    const settingsUrl = siteUrl(SETTINGS_PATH);
    const teamName = found.teamName ?? undefined;
    const branding = emailBranding(sending.fromName);
    const composed = alertEmail(alert, { teamName, link, settingsUrl }, branding);
    for (const person of found.people) {
      const result = await deliver(ctx, sending, {
        to: person.email,
        ...(await optOut(composed, person.userId, alert.organizationId, alert.kind)),
      });
      // A bad key, an unpaid account or an unverified domain fails for everyone alike.
      if (!result.ok && ["unauthorized", "billing", "domain"].includes(result.reason)) break;
    }
  },
});

/**
 * Sends one member their daily summary of what they chose to hear about by email since
 * the last one. Booked by `notifications.bookDigests`, which has already moved the
 * member's `lastDigestAt` on, so a summary is never sent twice.
 */
export const sendDigest = internalAction({
  args: { preferenceId: v.id("notificationPreferences"), since: v.number(), until: v.number() },
  handler: async (ctx, args) => {
    const sending = await loadSending(ctx);
    if (!sending) return;
    const found = await ctx.runQuery(internal.team.email.digestFor, args);
    if (!found || found.items.length === 0) return;
    const summary = digestEmail(
      {
        teamName: found.teamName ?? undefined,
        items: found.items,
        settingsUrl: siteUrl(SETTINGS_PATH),
      },
      emailBranding(sending.fromName),
    );
    await deliver(ctx, sending, {
      to: found.email,
      ...(await optOut(summary, found.userId, found.organizationId, "all")),
    });
  },
});

const DAY = 24 * 60 * 60 * 1000;

/**
 * Welcomes someone who just made a team, unless it is not their first: one welcome per
 * person. Booked by `afterCreateOrganization` in auth.ts a few seconds after the team is
 * made, so the trial it mentions has started.
 */
export const sendWelcome = internalAction({
  args: { organizationId: v.string(), userId: v.string() },
  handler: async (ctx, args) => {
    const sending = await loadSending(ctx);
    if (!sending) return;
    const found = await ctx.runQuery(internal.team.email.welcomeFor, args);
    if (!found) return;
    await deliver(ctx, sending, {
      to: found.email,
      ...welcomeEmail(
        {
          name: found.name || undefined,
          teamName: found.teamName,
          trialDays: found.trialDays,
          beta: found.beta,
          homeUrl: siteUrl("/"),
          uploadsUrl: siteUrl("/library"),
          readyMadeUrl: siteUrl("/automations/new"),
          brandUrl: siteUrl("/brand"),
        },
        emailBranding(sending.fromName),
      ),
    });
  },
});

/** The beta invite (beta.invite): a link to make an account. */
export const sendBetaInvite = internalAction({
  args: { testerId: v.id("betaTesters") },
  handler: async (ctx, args) => {
    const sending = await loadSending(ctx);
    if (!sending) return;
    const found = await ctx.runQuery(internal.team.beta.inviteFor, args);
    if (!found) return;
    await deliver(ctx, sending, {
      to: found.email,
      ...betaInviteEmail(
        {
          name: found.name,
          ...(found.metAt ? { metAt: found.metAt } : {}),
          signUpUrl: siteUrl("/sign-up"),
        },
        emailBranding(sending.fromName),
      ),
    });
  },
});

/** The email with an issued licence key (licenceIssuing.record books it once per key). */
export const sendLicenceKey = internalAction({
  args: { licenceId: v.id("issuedLicences") },
  handler: async (ctx, args) => {
    const sending = await loadSending(ctx);
    if (!sending) {
      console.warn("Email is not set up, so a licence key was issued but not emailed.");
      return;
    }
    const licence = await ctx.runQuery(internal.licence.licenceIssuing.forEmail, args);
    if (!licence || licence.emailedAt) return;
    await deliver(ctx, sending, {
      to: licence.email,
      ...licenceKeyEmail(
        {
          name: licence.name,
          edition: licence.edition,
          key: licence.key,
          ...(licence.copyUrl ? { copyUrl: licence.copyUrl } : {}),
          ...(licence.updatesUntil !== undefined ? { updatesUntil: licence.updatesUntil } : {}),
        },
        emailBranding(sending.fromName),
      ),
    });
    await ctx.runMutation(internal.licence.licenceIssuing.markEmailed, args);
  },
});

/** The one check-in a beta tester gets a few days after joining (beta.joined). */
export const sendBetaCheckIn = internalAction({
  args: { testerId: v.id("betaTesters") },
  handler: async (ctx, args) => {
    const sending = await loadSending(ctx);
    if (!sending) return;
    const found = await ctx.runQuery(internal.team.beta.checkInFor, args);
    if (!found) return;
    await ctx.runMutation(internal.team.beta.markCheckIn, args);
    await deliver(ctx, sending, {
      to: found.email,
      ...betaCheckInEmail(
        { name: found.name, uploaded: found.uploaded, uploadsUrl: siteUrl("/library") },
        emailBranding(sending.fromName),
      ),
    });
  },
});

export const welcomeFor = internalQuery({
  args: { organizationId: v.string(), userId: v.string() },
  handler: async (ctx, args) => {
    const teams = await ctx.runQuery(components.betterAuth.members.teamsFor, {
      userId: args.userId,
    });
    const team = teams.find((candidate) => candidate.id === args.organizationId);
    if (!team || teams.length > 1) return null;
    const person = await ctx.runQuery(components.betterAuth.members.contact, {
      userId: args.userId,
    });
    if (!person) return null;
    const trial = await ctx.db
      .query("teamTrials")
      .withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId))
      .unique();
    const fresh = trialsOn() && trial && trial.repeatOf === undefined && trial.paidAt === undefined;
    return {
      email: person.email,
      name: person.name,
      teamName: team.name,
      trialDays: fresh ? Math.max(1, Math.round((trial.endsAt - trial.startedAt) / DAY)) : null,
      beta:
        (await ctx.db
          .query("betaTesters")
          .withIndex("by_email", (q) => q.eq("email", person.email.trim().toLowerCase()))
          .first()) !== null,
    };
  },
});

/**
 * Tells a team's owner their free trial ends tomorrow, or has ended. Booked by
 * `trial.begin` for the moment it was set to end; does nothing when the team has bought
 * since, or its trial was moved.
 */
export const sendTrialReminder = internalAction({
  args: {
    organizationId: v.string(),
    endsAt: v.number(),
    kind: v.union(v.literal("ending"), v.literal("ended")),
  },
  handler: async (ctx, args) => {
    const sending = await loadSending(ctx);
    if (!sending) return;
    const found = await ctx.runQuery(internal.team.email.trialReminderFor, {
      organizationId: args.organizationId,
      endsAt: args.endsAt,
    });
    if (!found) return;
    const details = {
      name: found.name || undefined,
      teamName: found.teamName,
      buyUrl: buyUrl(),
      homeUrl: siteUrl("/"),
    };
    const branding = emailBranding(sending.fromName);
    await deliver(ctx, sending, {
      to: found.email,
      ...(args.kind === "ending"
        ? trialEndingEmail(details, branding)
        : trialEndedEmail(details, branding)),
    });
  },
});

/**
 * Sends one of the free trial's tips, or the thanks once a team bought, when
 * trialTips.tipFor says it should still go (convex/team/trialTips.ts). Each goes once.
 */
export const sendTrialTip = internalAction({
  args: sendTrialTipArgs,
  handler: (ctx, args) => sendTrialTipEmail(ctx, args),
});

export const trialReminderFor = internalQuery({
  args: { organizationId: v.string(), endsAt: v.number() },
  handler: async (ctx, args) => {
    // No "your trial is ending" emails while trials are off.
    if (!trialsOn()) return null;
    const trial = await ctx.db
      .query("teamTrials")
      .withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId))
      .unique();
    if (!trial || trial.paidAt !== undefined || trial.endsAt !== args.endsAt) return null;
    if (!trial.ownerId) return null;
    const team = await ctx.runQuery(components.betterAuth.members.contactsFor, {
      organizationId: args.organizationId,
    });
    const owner = team.members.find((member) => member.userId === trial.ownerId);
    if (!owner || !team.teamName) return null;
    return { email: owner.email, name: owner.name, teamName: team.teamName };
  },
});

export const authorize = internalQuery({
  args: { organizationId: v.string() },
  handler: async (ctx, args) => {
    const { userId } = await requireMember(ctx, args.organizationId, MANAGER_ROLES);
    const refuse = (message: string) => new ConvexError({ code: "forbidden", message });
    if (getEdition() !== "self-hosted" || fromEnvironment()) {
      throw refuse("Email for this dashboard is set by whoever runs it.");
    }
    const saved = await ctx.db.query("emailConnections").first();
    if (saved && saved.organizationId !== args.organizationId) {
      throw refuse("Email for this dashboard was set up by another team.");
    }
    return { userId, saved: saved ? { apiKeyCipher: saved.apiKeyCipher } : null };
  },
});

export const authorizeTest = internalQuery({
  args: { organizationId: v.string() },
  handler: async (ctx, args) => {
    return await requireMember(ctx, args.organizationId, MANAGER_ROLES);
  },
});

export const saved = internalQuery({
  args: {},
  handler: async (ctx) => {
    return await ctx.db.query("emailConnections").first();
  },
});

/** The addresses an alert is emailed to straight away. */
export const alertRecipients = internalQuery({
  args: { alertId: v.id("alerts") },
  handler: async (ctx, args) => {
    const alert = await ctx.db.get(args.alertId);
    if (!alert) return null;
    const team = await ctx.runQuery(components.betterAuth.members.contactsFor, {
      organizationId: alert.organizationId,
    });
    const people: { email: string; userId: string }[] = [];
    for (const member of team.members) {
      if (!isFor(alert, member.userId)) continue;
      const preference = await preferenceOf(ctx, alert.organizationId, member.userId);
      if (!wants(preference, alert.kind, "email")) continue;
      if (!emailsRightAway(preference, alert.kind)) continue;
      people.push({ email: member.email, userId: member.userId });
    }
    return {
      alert,
      teamName: team.teamName,
      recipients: people.map((person) => person.email),
      people,
    };
  },
});

/** What goes in one member's daily summary, and where it is sent. */
export const digestFor = internalQuery({
  args: digestForArgs,
  handler: (ctx, args) => digestForPerson(ctx, args),
});

export const save = internalMutation({
  args: {
    organizationId: v.string(),
    apiKeyCipher: v.string(),
    apiKeyHint: v.string(),
    fromEmail: v.string(),
    fromName: v.optional(v.string()),
    createdBy: v.string(),
  },
  handler: async (ctx, args) => {
    const fields = { ...args, status: "ok" as const, lastError: null };
    const existing = await ctx.db.query("emailConnections").first();
    if (existing) await ctx.db.replace(existing._id, fields);
    else await ctx.db.insert("emailConnections", fields);
  },
});

export const recordOutcome = internalMutation({
  args: { error: v.union(v.null(), v.string()) },
  handler: async (ctx, args) => {
    const existing = await ctx.db.query("emailConnections").first();
    if (!existing) return;
    const next = args.error ? ("failing" as const) : ("ok" as const);
    if (existing.status === next && existing.lastError === args.error) return;
    await ctx.db.patch(existing._id, { status: next, lastError: args.error });
  },
});

/**
 * Switches off what an unsubscribe link names: one kind of email, or every alert email
 * (the daily summary's link). Under the bell nothing changes. Returns what was switched
 * off, or null for a link we did not sign.
 */
export const unsubscribe = internalMutation({
  args: { token: v.string() },
  handler: async (ctx, args) => {
    const target = await readUnsubscribeToken(args.token);
    if (!target) return null;
    const existing = await preferenceOf(ctx, target.organizationId, target.userId);
    const kinds = { ...existing?.kinds };
    const names =
      target.scope === "all" ? NOTIFICATION_KINDS.map((entry) => entry.kind) : [target.scope];
    for (const name of names) kinds[name] = { ...kinds[name], email: false };
    if (existing) await ctx.db.patch(existing._id, { kinds });
    else
      await ctx.db.insert("notificationPreferences", {
        organizationId: target.organizationId,
        userId: target.userId,
        kinds,
      });
    return {
      scope: target.scope,
      title:
        target.scope === "all"
          ? null
          : (NOTIFICATION_KINDS.find((entry) => entry.kind === target.scope)?.title ?? null),
    };
  },
});

/** Keeps what toSend reported about an address: the latest bounce or spam complaint. */
export const recordProblem = internalMutation({
  args: {
    email: v.string(),
    kind: v.union(v.literal("bounced"), v.literal("complaint")),
    permanent: v.boolean(),
    reason: v.string(),
    at: v.number(),
  },
  handler: async (ctx, args) => {
    const email = args.email.trim().toLowerCase();
    const fields = { ...args, email, reason: args.reason.slice(0, 300) };
    const existing = await ctx.db
      .query("emailProblems")
      .withIndex("by_email", (q) => q.eq("email", email))
      .first();
    if (existing) await ctx.db.patch(existing._id, fields);
    else await ctx.db.insert("emailProblems", fields);
    // Counted on the Sent Emails page; a complaint also stops product news.
    await noteProblem(ctx, email, args.kind);
  },
});
