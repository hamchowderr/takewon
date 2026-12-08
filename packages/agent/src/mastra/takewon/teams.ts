import { createTeamsAdapter } from "@chat-adapter/teams";
import type { ActionChannelHandler, ChannelHandler } from "@mastra/core/channels";
import type { Message } from "chat";
import { env } from "../../lib/env";
import { LONG_CACHE_KEY } from "../lib/cost";
import { TURN_USER_KEY } from "../lib/turn-user";
import { rememberSession } from "./session-store";
import { convexSiteUrl, dashboardSecret, signForDashboard } from "./slack";
import { THREAD_KEY, type ChatThread } from "./thread-run";
import { plainToolCards } from "./tool-cards";

/**
 * The agent in Microsoft Teams, on the dashboard's ONE Teams bot (TEAMS_APP_ID,
 * TEAMS_APP_PASSWORD and, for a bot that serves one Microsoft organization,
 * TEAMS_APP_TENANT_ID). Teams posts each message to this server's Teams webhook, the
 * bot's messaging endpoint.
 *
 * A team links its Microsoft organization in Settings and uploads the dashboard's Teams
 * app. Teams says who wrote by their Microsoft account id; the dashboard finds them on the
 * team that linked that organization, and the agent acts as them, with their rights and
 * nothing more. Someone not linked gets a short answer saying how to link, and nothing else.
 */

export type TeamsPerson =
  | { ok: true; userId: string; name: string; organizationId: string; convexToken: string }
  | { ok: false; reason: "not_connected" }
  // `connectUrl`: where they link their Microsoft account in one go.
  | { ok: false; reason: "not_linked"; connectUrl?: string }
  | { ok: false; reason: "refused"; message: string };

type Ask = (body: Record<string, string>) => Promise<TeamsPerson | null>;

const askDashboard: Ask = async (body) => {
  const site = convexSiteUrl();
  const secret = dashboardSecret();
  if (!site || !secret) return null;
  try {
    const response = await fetch(`${site}/teams/person`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${await signForDashboard(secret)}`,
        "content-type": "application/json",
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) throw new Error(`The dashboard answered ${response.status}`);
    return (await response.json()) as TeamsPerson;
  } catch (error) {
    console.error("[teams] could not reach the dashboard", error);
    return null;
  }
};

let ask: Ask = askDashboard;

/** For tests: answer the dashboard's side without a deployment. Pass nothing to undo. */
export function useDashboardForTests(answer?: Ask): void {
  ask = answer ?? askDashboard;
}

/** The parts of a Teams message the dashboard needs, from the activity Teams sent. */
type Activity = {
  serviceUrl?: string;
  from?: { aadObjectId?: string };
  conversation?: { id?: string; tenantId?: string; conversationType?: string };
  channelData?: { tenant?: { id?: string }; team?: { id?: string; name?: string } };
};

/** What the dashboard is asked about a message: who wrote, in which organization and team. */
export function questionFor(raw: unknown): Record<string, string> | null {
  const activity = (raw ?? {}) as Activity;
  const tenantId = activity.conversation?.tenantId ?? activity.channelData?.tenant?.id;
  const aadObjectId = activity.from?.aadObjectId;
  if (!tenantId || !aadObjectId) return null;
  const team = activity.channelData?.team;
  // A message in the person's own chat with the bot: that chat is where their alerts go.
  const personal =
    activity.conversation?.conversationType === "personal" && activity.conversation.id
      ? activity.conversation.id
      : null;
  return {
    tenantId,
    aadObjectId,
    ...(team?.id && activity.serviceUrl
      ? { teamId: team.id, teamName: team.name ?? "", serviceUrl: activity.serviceUrl }
      : {}),
    ...(personal && activity.serviceUrl
      ? { personalConversationId: personal, serviceUrl: activity.serviceUrl }
      : {}),
  };
}

/** The public site: help, getting access and support. */
function productSite(): string {
  return (env.PRODUCT_SITE_URL || "https://takewon.com").replace(/\/+$/, "");
}

function botName(): string {
  return env.TEAMS_APP_NAME || "takewon";
}

/** What the agent does, how to start, and that its answers are AI's. */
export function helpText(): string {
  const site = productSite();
  const name = botName();
  return [
    `I'm ${name}. I build, test and run your team's video automations, check on runs and find clips. I act as you, with the rights you have in ${name}.`,
    'Try "Check my runs" or "Build an automation that captions every new upload". In a channel, tag me so I see the message.',
    `New to ${name}? [Ask for access](${site}).`,
    `My answers are written by AI and can be wrong. [Report a problem](${site}/support).`,
  ].join("\n\n");
}

/**
 * The few words Teams' own rules say a bot must answer at once, signed in or not: hi,
 * hello and help. A mention with nothing else is answered with the help as well. Anything
 * else goes on to the agent.
 */
export function quickReply(text: string): string | null {
  const words = text
    .replace(/<at>[^<]*<\/at>/gi, "")
    .replace(new RegExp(`@${botName()}`, "gi"), "")
    .replace(/[^\p{L}\s]/gu, "")
    .trim()
    .toLowerCase();
  // A bare @mention, with nothing after it, gets the help too.
  const mentionOnly = words === "" && /<at>|@/i.test(text);
  if (mentionOnly || words === "help" || words === "what can you do") return helpText();
  if (["hi", "hello", "hey", "hi there", "hello there"].includes(words)) {
    return `Hi! ${helpText()}`;
  }
  return null;
}

type Installed = {
  action: string;
  channelId?: string;
  raw: unknown;
  adapter: { postMessage: (threadId: string, message: { markdown: string }) => Promise<unknown> };
};

/**
 * The welcome when the app is added. In a person's own chat, once, when they add it; in a
 * team, only in the channel it was added to, saying who added it.
 */
export function welcomeText(raw: unknown): string {
  const activity = (raw ?? {}) as {
    from?: { name?: string };
    conversation?: { conversationType?: string };
  };
  const name = botName();
  if (activity.conversation?.conversationType === "personal") {
    return `Hi, thanks for adding me. ${helpText()}`;
  }
  const who = activity.from?.name?.trim();
  return [
    `${who || "Someone"} added ${name} here. Tag @${name} in this channel to build, test or run your team's video automations, or to check on runs. Alerts about failed runs, approvals and reviews can post here too.`,
    `Each person links their Microsoft account to ${name} once, so I act as them. Tag me with "help" for more.`,
  ].join("\n\n");
}

export async function welcomeOnInstall(event: Installed): Promise<void> {
  // An upgrade of an app already there is not a new install: no second welcome.
  if (event.action !== "add" || !event.channelId) return;
  try {
    await event.adapter.postMessage(event.channelId, { markdown: welcomeText(event.raw) });
  } catch (error) {
    console.error("[teams] could not post the welcome", error);
  }
}

/** What someone the agent cannot help is told, where they wrote. */
export function refusalText(person: TeamsPerson | null): string {
  if (!person) return "I can't reach the dashboard right now. Try again in a minute.";
  if (person.ok) return "";
  switch (person.reason) {
    case "refused":
      return person.message;
    case "not_linked":
      return person.connectUrl
        ? `I don't know who you are on the team yet. [Connect your Microsoft account](${person.connectUrl}), then write to me again.`
        : 'I only work for people on the team who linked their Microsoft account. Open Settings in the dashboard, go to Microsoft Teams, press "Link my Microsoft account", then write to me again.';
    default:
      return `Your Microsoft organization is not linked to a team in ${botName()} yet. A team owner can link it in Settings under Microsoft Teams. New to ${botName()}? [Ask for access](${productSite()}), or write "help".`;
  }
}

type ReviewAnswer = { handled: false } | { handled: true; added: boolean; message: string | null };

type AskReview = (body: Record<string, string>) => Promise<ReviewAnswer | null>;

const askReviewOfDashboard: AskReview = async (body) => {
  const site = convexSiteUrl();
  const secret = dashboardSecret();
  if (!site || !secret) return null;
  try {
    const response = await fetch(`${site}/teams/review-reply`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${await signForDashboard(secret)}`,
        "content-type": "application/json",
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) throw new Error(`The dashboard answered ${response.status}`);
    return (await response.json()) as ReviewAnswer;
  } catch (error) {
    console.error("[teams] could not reach the dashboard", error);
    return null;
  }
};

let askReview: AskReview = askReviewOfDashboard;

/** For tests: answer the dashboard's review side without a deployment. */
export function useReviewDashboardForTests(answer?: AskReview): void {
  askReview = answer ?? askReviewOfDashboard;
}

type ThreadActivity = Activity & {
  id?: string;
  text?: string;
};

/**
 * A reply in a Teams channel thread: the channel's conversation, the thread's first
 * message, and this message. Teams names a thread as "<channel>;messageid=<first>".
 */
export function reviewQuestionFor(raw: unknown, text: string): Record<string, string> | null {
  const activity = (raw ?? {}) as ThreadActivity;
  const conversation = activity.conversation?.id ?? "";
  const at = conversation.indexOf(";messageid=");
  if (at < 0) return null;
  const rootActivityId = conversation.slice(at + ";messageid=".length);
  const tenantId = activity.conversation?.tenantId ?? activity.channelData?.tenant?.id;
  const aadObjectId = activity.from?.aadObjectId;
  if (!rootActivityId || !activity.id || !tenantId || !aadObjectId) return null;
  return {
    tenantId,
    aadObjectId,
    conversationId: conversation.slice(0, at),
    rootActivityId,
    activityId: activity.id,
    text: text || activity.text || "",
    botName: botName(),
  };
}

/** The channel thread a Teams message is in ("<channel>;messageid=<first>"), if any. */
export function teamsThreadOf(raw: unknown): ChatThread | null {
  const conversation = ((raw ?? {}) as ThreadActivity).conversation?.id ?? "";
  return conversation.includes(";messageid=") ? { app: "teams", thread: conversation } : null;
}

/**
 * A message in a review thread goes into the review, not to the agent. True when it was
 * taken care of that way.
 */
async function asReviewReply(
  thread: { post: (text: string) => Promise<unknown> },
  message: Message,
) {
  const question = reviewQuestionFor(message.raw, message.text);
  if (!question) return false;
  const answer = await askReview(question);
  if (!answer?.handled) return false;
  if (answer.message) await thread.post(answer.message);
  return true;
}

/**
 * Messages in a channel that do not tag the bot. Teams sends them because the app may
 * read its channels' messages; only replies in a review thread are kept, the rest are
 * left alone, so the agent still answers only when it is tagged.
 */
export const teamsReviewRepliesOnly: ChannelHandler = async (thread, message) => {
  if (!thread.id.startsWith("teams:")) return;
  if (message.author.isBot || message.author.isMe) return;
  await asReviewReply(thread, message);
};

/**
 * Before the agent answers a Teams message: find who wrote it on the team, and let the
 * run act as them. Like Slack, the Mastra thread belongs to `channel:<thread id>`.
 */
export const asTheTeamsWriter: ChannelHandler = async (thread, message: Message, next, ctx) => {
  if (message.author.isBot || message.author.isMe) return;
  // Tagging the bot in a review thread still adds the reply to the review.
  if (await asReviewReply(thread, message)) return;
  const quick = quickReply(message.text ?? "");
  if (quick) {
    await thread.post(quick);
    return;
  }
  // Teams wants a sign within two seconds; the dashboard and the agent take longer.
  const stopTyping = keepTyping(thread);
  try {
    const question = questionFor(message.raw);
    const person = question ? await ask(question) : null;
    if (!person?.ok) {
      await thread.post(refusalText(person));
      return;
    }
    await answerAs(person, thread, message, next, ctx);
  } finally {
    stopTyping();
  }
};

/** Teams drops a typing sign after a few seconds, so it is sent again until the answer. */
export function keepTyping(thread: { startTyping?: () => Promise<unknown> }): () => void {
  if (!thread.startTyping) return () => {};
  const send = () => void thread.startTyping?.().catch(() => undefined);
  send();
  const timer = setInterval(send, 3_000);
  return () => clearInterval(timer);
}

async function answerAs(
  person: Extract<TeamsPerson, { ok: true }>,
  ...[thread, message, next, ctx]: Parameters<ChannelHandler>
) {
  const resourceId = `channel:${thread.id}`;
  rememberSession(resourceId, {
    convexToken: person.convexToken,
    organizationId: person.organizationId,
    automationId: null,
  });
  ctx.requestContext.set(TURN_USER_KEY, resourceId);
  // A reply under one of the dashboard's posts: the agent is told which run it is about.
  const where = teamsThreadOf(message.raw);
  if (where) ctx.requestContext.set(THREAD_KEY, where);
  // Chat-app messages come minutes apart: keep the prompt cached an hour (lib/cost.ts).
  ctx.requestContext.set(LONG_CACHE_KEY, true);
  await next(thread, message);
}

/** Whether this server has the dashboard's Teams bot set up. */
export function teamsReady(): boolean {
  return Boolean(
    env.TEAMS_APP_ID && env.TEAMS_APP_PASSWORD && dashboardSecret() && convexSiteUrl(),
  );
}

type TeamsAdapterLike = {
  initialize: (chat: never) => Promise<void>;
  stream?: (threadId: string, textStream: never, options?: Record<string, unknown>) => unknown;
};

/**
 * What the Teams Store asks of the adapter: the agent's answers carry Teams' "AI generated"
 * label, and adding the app posts a welcome. The Chat SDK hands installs to the chat
 * instance the adapter is given, so that instance is wrapped to see them first.
 */
export function withStoreRules<A extends TeamsAdapterLike>(adapter: A): A {
  const stream = adapter.stream?.bind(adapter);
  if (stream) {
    adapter.stream = (threadId, textStream, options) =>
      stream(threadId, textStream, { ...options, aiGenerated: true });
  }
  const initialize = adapter.initialize.bind(adapter);
  adapter.initialize = (chat: never) =>
    initialize(
      new Proxy(chat as object, {
        get(target, key) {
          const value = Reflect.get(target, key, target) as unknown;
          if (key === "processInstalled") {
            return (event: Installed, options?: { waitUntil?: (p: Promise<unknown>) => void }) => {
              const welcome = welcomeOnInstall(event);
              options?.waitUntil?.(welcome);
              return typeof value === "function" ? value.call(target, event, options) : undefined;
            };
          }
          return typeof value === "function" ? value.bind(target) : value;
        },
      }) as never,
    );
  return adapter;
}

/** The Teams adapter entry for the agent controller, or none without a bot. */
export function teamsAdapter() {
  if (!teamsReady()) return undefined;
  return {
    adapter: withStoreRules(
      createTeamsAdapter({
        appId: env.TEAMS_APP_ID,
        appPassword: env.TEAMS_APP_PASSWORD,
        ...(env.TEAMS_APP_TENANT_ID
          ? { appType: "SingleTenant" as const, appTenantId: env.TEAMS_APP_TENANT_ID }
          : { appType: "MultiTenant" as const }),
      }),
    ),
    toolDisplay: plainToolCards,
    formatError: () => ({
      markdown: "Something went wrong on my side and I stopped. Try asking again.",
    }),
  };
}

// Approve and Send back on an alert card the dashboard posted in a Teams channel. Teams
// sends the press to this server (the bot's messaging endpoint), so it is handed straight
// to the dashboard, which finds who pressed it by their Microsoft account and decides as
// them. Every other button (the agent's own tool approvals) goes to the default handler.

/** Our alert buttons' action ids. Kept in step with convex/lib/chatAlerts/teams.ts. */
const ALERT_PREFIX = "takewon_alert_";

export type PressAnswer = { ok: boolean; message: string };
type AskPress = (body: Record<string, unknown>) => Promise<PressAnswer | null>;

const askPressDashboard: AskPress = async (body) => {
  const site = convexSiteUrl();
  const secret = dashboardSecret();
  if (!site || !secret) return null;
  try {
    const response = await fetch(`${site}/teams/alert-action`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${await signForDashboard(secret)}`,
        "content-type": "application/json",
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) throw new Error(`The dashboard answered ${response.status}`);
    return (await response.json()) as PressAnswer;
  } catch (error) {
    console.error("[teams] could not reach the dashboard", error);
    return null;
  }
};

let askPress: AskPress = askPressDashboard;

/** For tests: answer presses without a deployment. Pass nothing to undo. */
export function usePressDashboardForTests(answer?: AskPress): void {
  askPress = answer ?? askPressDashboard;
}

export const onTeamsAlertButton: ActionChannelHandler = async (event, defaultHandler) => {
  const decision = event.actionId.startsWith(ALERT_PREFIX)
    ? event.actionId.slice(ALERT_PREFIX.length)
    : null;
  if (!decision || !event.threadId.startsWith("teams:")) {
    await defaultHandler();
    return;
  }
  const who = questionFor(event.raw);
  if (event.user.isBot || !event.value || !who) return;
  const answer = await askPress({
    tenantId: who.tenantId,
    aadObjectId: who.aadObjectId,
    runStepId: event.value,
    decision,
    // A tool the agent asks about: the settings as the person left them, and why not.
    inputs: event.values ?? {},
  });
  // When it worked the dashboard changes the card itself to say so.
  if (answer?.ok) return;
  await event.thread?.post(
    answer?.message ?? "I can't reach the dashboard right now. Try again in a minute.",
  );
};
