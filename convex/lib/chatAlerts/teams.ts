// Alerts in Microsoft Teams, posted by the dashboard's one bot as Adaptive Cards: in the
// channel the team picked in Settings, and in each member's own 1:1 chat with the bot.
// The channel takes the team's alerts (failed runs, approvals and the rest); the 1:1 chat
// takes what is for that one person (a mention of them, the agent's answer to them) and,
// when the team has no channel, everything else the member asked for, like Slack, Discord
// and Telegram. An approval names who it waits for (tagged in a channel, so Teams tells
// them) and carries Approve and Send back. Teams hands a press to the agent server, which
// passes it to Convex POST /teams/alert-action; that finds who pressed by their Microsoft
// account and decides through `chatAlerts.decideFromChat`.
import { internal } from "../../_generated/api";
import type { Id } from "../../_generated/dataModel";
import type { ActionCtx } from "../../_generated/server";
import { botToken } from "../microsoftTeamsApp/channels";
import { DEFAULT_BOT_NAME } from "../teamsApp";
import type { AgentToolAskSetting } from "@takewon/automation-core";
import { actionIdFor } from "./chatFormats";
import type { ChatAlert, ChatSender, ChatTarget } from "./index";
import { FORM_REASON, FORM_SETTING, shownValue } from "./toolAnswers";

/** One input for a setting the agent chose, filled with its choice. */
function teamsField(setting: AgentToolAskSetting): unknown {
  const options = setting.type === "yes-no" ? ["Yes", "No"] : setting.choices;
  const now =
    setting.value === null || setting.value === undefined ? "" : shownValue(setting.value);
  const base = { id: `${FORM_SETTING}${setting.name}`, label: setting.label };
  return options.length > 0
    ? {
        type: "Input.ChoiceSet",
        ...base,
        style: "compact",
        value: options.includes(now) ? now : undefined,
        choices: options.map((title) => ({ title, value: title })),
      }
    : { type: "Input.Text", ...base, value: now };
}

/** The inputs on a tool ask's card: each setting the agent chose, and Why Not. */
function teamsToolFields(alert: Partial<Pick<ChatAlert, "toolAsk">>): unknown[] {
  if (!alert.toolAsk) return [];
  return [
    ...alert.toolAsk.settings.filter((setting) => setting.mayChange).map(teamsField),
    {
      type: "Input.Text",
      id: FORM_REASON,
      label: "Why Not",
      placeholder: "Only for Say No. The agent reads it.",
      isMultiline: true,
    },
  ];
}

/** Someone an approval waits for: tagged when their Microsoft account is known. */
export type Tagged = { name: string; aadObjectId: string | null };

type Address = { serviceUrl: string; conversationId: string };

/** A team channel's conversation ("19:…@thread.tacv2"), not a person's chat with the bot. */
export function teamsChannel(conversationId: string): boolean {
  return conversationId.includes("@thread");
}

/** How Teams names the thread under a channel message, as the agent sees it. */
export function teamsThread(conversationId: string, messageId: string): string {
  return `${conversationId.split(";")[0]};messageid=${messageId}`;
}
type Ref = Address & { activityId: string };
/** What is kept of a sent card, so settling can draw it again without the buttons. */
type Kept = Pick<ChatAlert, "title" | "lines" | "link" | "linkLabel"> & { who: Tagged[] };

function tagOf(person: Tagged): string {
  return person.aadObjectId ? `<at>${person.name}</at>` : person.name;
}

function mentions(who: Tagged[]) {
  return who
    .filter((person) => person.aadObjectId)
    .map((person) => ({
      type: "mention",
      text: tagOf(person),
      mentioned: { id: person.aadObjectId, name: person.name },
    }));
}

/**
 * An alert as a Teams Adaptive Card: its title, its lines, who an approval waits for,
 * and Approve / Send back (or how it ended, once decided). Exported for the tests.
 */
export function teamsCard(
  alert: Kept & Pick<ChatAlert, "runStepId" | "actions"> & Partial<Pick<ChatAlert, "toolAsk">>,
  outcome?: string,
) {
  const body: unknown[] = [
    { type: "TextBlock", text: alert.title, weight: "Bolder", wrap: true },
    ...alert.lines
      .filter((line) => line.trim() !== "")
      .map((line) => ({ type: "TextBlock", text: line, wrap: true })),
  ];
  if (alert.who.length > 0) {
    body.push({
      type: "TextBlock",
      text: `For ${alert.who.map(tagOf).join(", ")}`,
      wrap: true,
      isSubtle: true,
    });
  }
  if (outcome) body.push({ type: "TextBlock", text: outcome, weight: "Bolder", wrap: true });
  else if (alert.runStepId && alert.actions?.length) body.push(...teamsToolFields(alert));
  const actions: unknown[] = [];
  if (!outcome && alert.runStepId && alert.actions?.length) {
    for (const action of alert.actions) {
      actions.push({
        type: "Action.Submit",
        title: action.label,
        ...(action.id === "approve" ? { style: "positive" } : {}),
        data: { actionId: actionIdFor(action.id), value: alert.runStepId },
      });
    }
  }
  // The Teams Store wants a button that leaves Teams to say where it goes.
  actions.push({
    type: "Action.OpenUrl",
    title: `${alert.linkLabel} in ${process.env.TEAMS_APP_NAME || DEFAULT_BOT_NAME}`,
    url: alert.link,
  });
  const entities = mentions(alert.who);
  return {
    contentType: "application/vnd.microsoft.card.adaptive",
    content: {
      $schema: "http://adaptivecards.io/schemas/adaptive-card.json",
      type: "AdaptiveCard",
      version: "1.4",
      body,
      actions,
      ...(entities.length > 0 ? { msteams: { entities } } : {}),
    },
  };
}

function activitiesUrl(address: Address): string {
  return `${address.serviceUrl.replace(/\/+$/, "")}/v3/conversations/${encodeURIComponent(
    address.conversationId,
  )}/activities`;
}

/** Where one Teams alert goes: the team's channel, or one member's own chat with the bot. */
type Target =
  | ({ to: "channel" } & Address)
  | {
      to: "person";
      linkId: Id<"teamsPeople">;
      aadObjectId: string;
      tenantId: string;
      conversationId: string | null;
      serviceUrl: string;
      /** The team has a channel too, which takes the team's alerts. */
      channelToo: boolean;
    };

/** Alerts that are for one person, so never posted to the whole channel. */
const PERSONAL_KINDS: ChatAlert["kind"][] = ["mention", "agent_answer"];

/**
 * Whether an alert is sent to this target. Mentions and client feedback are also review
 * activity, posted in the channel as the comment's own thread (convex/lib/teamsPosts.ts),
 * where replies go back to the review; the agent's answer is for the one who asked.
 */
export function goesTo(
  kind: ChatAlert["kind"],
  target: Pick<Target, "to"> & { channelToo?: boolean },
) {
  if (target.to === "channel") {
    return !PERSONAL_KINDS.includes(kind) && kind !== "client_feedback";
  }
  return PERSONAL_KINDS.includes(kind) || !target.channelToo;
}

/**
 * A member's 1:1 chat with the bot: the one they wrote in, or a new one. Teams makes it
 * from their Microsoft account and organization, as long as the app is installed for them
 * (it is once anyone in their organization uploaded it for everyone, or they opened it);
 * otherwise Teams answers 403 and the alert is left for the dashboard's own list.
 */
async function personalChat(
  ctx: ActionCtx,
  token: string,
  target: Extract<Target, { to: "person" }>,
): Promise<Address | null> {
  if (target.conversationId) {
    return { serviceUrl: target.serviceUrl, conversationId: target.conversationId };
  }
  const appId = process.env.TEAMS_APP_ID;
  if (!appId) return null;
  const response = await fetch(`${target.serviceUrl.replace(/\/+$/, "")}/v3/conversations`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify({
      bot: { id: `28:${appId}` },
      members: [{ id: target.aadObjectId }],
      channelData: { tenant: { id: target.tenantId } },
      tenantId: target.tenantId,
    }),
  }).catch(() => null);
  if (!response?.ok) {
    console.warn(`Teams did not open a chat for an alert: ${response?.status ?? "no answer"}`);
    return null;
  }
  const made = (await response.json().catch(() => ({}))) as { id?: string };
  if (!made.id) return null;
  await ctx.runMutation(internal.integrations.microsoftTeams.rememberPersonalChat, {
    id: target.linkId,
    conversationId: made.id,
    serviceUrl: target.serviceUrl,
  });
  return { serviceUrl: target.serviceUrl, conversationId: made.id };
}

export const teamsSender: ChatSender = {
  app: "teams",

  // The column shows once the team has an alerts channel, or once the member linked their
  // Microsoft account (their own chat with the bot then takes their alerts).
  async isLinked(ctx, organizationId, userId) {
    const tenant = await ctx.db
      .query("teamsTenants")
      .withIndex("by_organization", (q) => q.eq("organizationId", organizationId))
      .unique();
    if (tenant?.alertConversationId) return true;
    const link = await ctx.db
      .query("teamsPeople")
      .withIndex("by_member", (q) => q.eq("organizationId", organizationId).eq("userId", userId))
      .unique();
    return link !== null;
  },

  // One post in the channel, however many members want it there, and one in each linked
  // member's own chat for what is theirs alone.
  async targets(ctx, organizationId, userIds) {
    const tenant = await ctx.db
      .query("teamsTenants")
      .withIndex("by_organization", (q) => q.eq("organizationId", organizationId))
      .unique();
    if (!tenant) return [];
    const targets: ChatTarget[] = [];
    const channelToo = Boolean(tenant.alertConversationId && tenant.alertServiceUrl);
    if (tenant.alertConversationId && tenant.alertServiceUrl) {
      const channel: Target = {
        to: "channel",
        serviceUrl: tenant.alertServiceUrl,
        conversationId: tenant.alertConversationId,
      };
      targets.push({ address: JSON.stringify(channel) });
    }
    const people = await ctx.runQuery(internal.integrations.microsoftTeams.personalTargets, {
      organizationId,
      userIds,
    });
    for (const person of people) {
      const target: Target = {
        to: "person",
        linkId: person.linkId,
        aadObjectId: person.aadObjectId,
        tenantId: person.tenantId,
        conversationId: person.conversationId,
        serviceUrl: person.serviceUrl,
        channelToo,
      };
      targets.push({ userId: person.userId, address: JSON.stringify(target) });
    }
    return targets;
  },

  async send(ctx, alert, target) {
    const parsed = JSON.parse(target.address) as Target | Address;
    // Kept before personal chats were added: a bare address is the team's channel.
    const where: Target = "to" in parsed ? parsed : { to: "channel", ...parsed };
    if (!goesTo(alert.kind, where)) return null;
    const token = await botToken();
    if (!token) return null;
    const address = where.to === "channel" ? where : await personalChat(ctx, token, where);
    if (!address) return null;
    // In a channel an approval tags who it waits for; in a 1:1 chat it is already theirs.
    const who: Tagged[] =
      alert.kind === "approval_waiting" && where.to === "channel"
        ? await ctx.runQuery(internal.integrations.microsoftTeams.alertTags, {
            alertId: alert.alertId,
          })
        : [];
    const kept: Kept = {
      title: alert.title,
      lines: alert.lines,
      link: alert.link,
      linkLabel: alert.linkLabel,
      who,
    };
    const response = await fetch(activitiesUrl(address), {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({
        type: "message",
        summary: alert.title,
        attachments: [
          teamsCard({
            ...kept,
            runStepId: alert.runStepId,
            actions: alert.actions,
            toolAsk: alert.toolAsk,
          }),
        ],
      }),
    }).catch(() => null);
    if (!response?.ok) {
      console.warn(`Teams did not take an alert: ${response?.status ?? "no answer"}`);
      return null;
    }
    const sent = (await response.json().catch(() => ({}))) as { id?: string };
    if (!sent.id) return null;
    const ref: Ref = {
      serviceUrl: address.serviceUrl,
      conversationId: address.conversationId,
      activityId: sent.id,
    };
    return {
      ref: JSON.stringify(ref),
      text: JSON.stringify(kept),
      // In a team channel the message starts a thread that people reply in.
      ...(teamsChannel(address.conversationId)
        ? { thread: teamsThread(address.conversationId, sent.id) }
        : {}),
    };
  },

  async settle(_ctx, message, outcome) {
    const token = await botToken();
    if (!token) return;
    const ref = JSON.parse(message.ref) as Ref;
    const kept = JSON.parse(message.text) as Kept;
    await fetch(`${activitiesUrl(ref)}/${encodeURIComponent(ref.activityId)}`, {
      method: "PUT",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({
        type: "message",
        id: ref.activityId,
        summary: kept.title,
        attachments: [teamsCard(kept, outcome)],
      }),
    });
  },
};
