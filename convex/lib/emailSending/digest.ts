import { explainFailure } from "@takewon/automation-core";
import { type DigestItem } from "@takewon/email";
import { v, type ObjectType } from "convex/values";
import { components } from "../../_generated/api";
import type { Doc } from "../../_generated/dataModel";
import { type QueryCtx } from "../../_generated/server";
import { isFor } from "../alerts";
import { alertHref, emailsRightAway, wants } from "../notifications";
import { siteUrl } from "./sending";

function digestLine(alert: Doc<"alerts">): Omit<DigestItem, "url"> {
  switch (alert.kind) {
    case "mention":
      return {
        title: `${alert.from ?? "Someone"} mentioned you in ${alert.automationName}`,
        detail: alert.message,
      };
    case "agent_answer":
      return {
        title: `The agent answered you in ${alert.automationName}`,
        detail: alert.message,
      };
    case "ready_for_review":
      return {
        title: `${alert.stepName ?? "A deliverable"} in ${alert.automationName} is ready for review`,
      };
    case "client_feedback":
      return {
        title: `${alert.from ?? "A client"} left feedback on ${alert.automationName}`,
        detail: alert.message,
      };
    case "approval_timed_out":
      return {
        title: `${alert.automationName}: an approval ran out of time`,
        detail: alert.message,
      };
    case "clip_finished":
      return { title: `${alert.automationName} finished`, detail: alert.message };
    case "footage_problem":
      return {
        title: `${alert.automationName}: footage needs another look`,
        detail: alert.message.split("\n")[0],
      };
    case "rights_ending":
      return {
        title: alert.stepName
          ? `${alert.automationName}'s rights for ${alert.stepName} end soon`
          : `Usage rights for ${alert.automationName} end soon`,
        detail: alert.message,
      };
    case "approval_waiting":
      return {
        title: `${alert.automationName} is waiting for your approval`,
        detail: alert.message,
      };
    default:
      return {
        title: `${alert.automationName} failed`,
        detail: `${alert.stepName ? `${alert.stepName}: ` : ""}${explainFailure(alert.message).reason}`,
      };
  }
}

export const digestForArgs = {
  preferenceId: v.id("notificationPreferences"),
  since: v.number(),
  until: v.number(),
};

export async function digestForPerson(ctx: QueryCtx, args: ObjectType<typeof digestForArgs>) {
  const preference = await ctx.db.get(args.preferenceId);
  if (!preference) return null;
  const team = await ctx.runQuery(components.betterAuth.members.contactsFor, {
    organizationId: preference.organizationId,
  });
  const member = team.members.find((candidate) => candidate.userId === preference.userId);
  if (!member) return null;
  const alerts = await ctx.db
    .query("alerts")
    .withIndex("by_organization", (q) =>
      q
        .eq("organizationId", preference.organizationId)
        .gt("_creationTime", args.since)
        .lte("_creationTime", args.until),
    )
    .take(500);
  const items: DigestItem[] = [];
  for (const alert of alerts) {
    if (!isFor(alert, member.userId)) continue;
    if (!wants(preference, alert.kind, "email")) continue;
    // Those were emailed when they happened.
    if (emailsRightAway(preference, alert.kind)) continue;
    items.push({ ...digestLine(alert), url: siteUrl(alertHref(alert)) });
  }
  return {
    email: member.email,
    userId: member.userId,
    organizationId: preference.organizationId,
    teamName: team.teamName,
    items,
  };
}
