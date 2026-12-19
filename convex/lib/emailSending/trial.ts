import { thanksEmail, trialTipEmail } from "@takewon/email";
import { v, type ObjectType } from "convex/values";
import { internal } from "../../_generated/api";
import { type ActionCtx } from "../../_generated/server";
import { buyUrl } from "../trial";
import { tip as trialTip } from "../../team/trialTips";
import { emailBranding } from "../emailBranding";
import { siteUrl, SETTINGS_PATH, loadSending, optOut, deliver } from "./sending";

export const sendTrialTipArgs = {
  organizationId: v.string(),
  tip: trialTip,
  runId: v.optional(v.id("runs")),
  // Moving previews of the clips, for the "clips ready" tip.
  previews: v.optional(v.array(v.string())),
};

export async function sendTrialTipEmail(ctx: ActionCtx, args: ObjectType<typeof sendTrialTipArgs>) {
  const sending = await loadSending(ctx);
  if (!sending) return;
  const found = await ctx.runQuery(internal.team.trialTips.tipFor, {
    organizationId: args.organizationId,
    tip: args.tip,
  });
  if (!found) return;
  const branding = emailBranding(sending.fromName);
  const name = found.name || undefined;
  const composed =
    args.tip === "thanks"
      ? thanksEmail({ name, teamName: found.teamName, homeUrl: siteUrl("/") }, branding)
      : await optOut(
          trialTipEmail(
            {
              tip: args.tip === "come_back_later" ? "come_back" : args.tip,
              name,
              teamName: found.teamName,
              uploadsUrl: siteUrl("/library"),
              readyMadeUrl: siteUrl("/automations/new"),
              ...(args.runId ? { runUrl: siteUrl(`/runs/${args.runId}`) } : {}),
              ...(args.previews?.length ? { previews: args.previews } : {}),
              buyUrl: buyUrl(),
              homeUrl: siteUrl("/"),
              settingsUrl: siteUrl(SETTINGS_PATH),
            },
            branding,
          ),
          found.userId,
          args.organizationId,
          "trial_tips",
        );
  const result = await deliver(ctx, sending, { to: found.email, ...composed });
  if (result.ok) {
    await ctx.runMutation(internal.team.trialTips.recordSent, {
      organizationId: args.organizationId,
      tip: args.tip,
    });
  }
}
