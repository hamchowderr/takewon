import { createTool } from "@mastra/core/tools";
import { z } from "zod";
import {
  makeBrowser,
  ok,
  pageOf,
  type PassBrowser,
  refsOf,
  REHEARSAL_MAX_STEPS,
  TakeProblem,
  type TakeRequest,
  THREAD,
} from "./page-recording-browser";
import { type RefMap, type WalkStep, type Target, targetOfRef, MAX_STEPS } from "./walkthrough";
import { env } from "../../lib/env";
import { Agent } from "@mastra/core/agent";
import { TEAM_KEY, onTeamKey } from "./team-key";
import { RequestContext } from "@mastra/core/request-context";

/**
 * A click path that starts on a page: the start page put first when the model did not
 * open it, and repeated goto's to the same page dropped.
 */
export function pathFrom(steps: WalkStep[], url: string): WalkStep[] {
  const path: WalkStep[] = steps[0]?.do === "goto" ? [] : [{ do: "goto", url }];
  for (const step of steps) {
    const last = path[path.length - 1];
    if (step.do === "goto" && last?.do === "goto" && last.url === step.url) continue;
    path.push(step);
  }
  if (!path.some((step) => step.do !== "goto")) {
    throw new TakeProblem(
      "The agent could not find anything to click on that page for this line. Check the page address, or say more about what to show.",
      "no_path",
    );
  }
  return path.slice(0, MAX_STEPS);
}

export function hostOf(url: string) {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}

// --- Rehearsal -----------------------------------------------------------------------

export const REHEARSAL_INSTRUCTIONS = `You prepare a short screen recording of a web page for a video. You are given the line that is said over the recording and the page it starts on. Use the browser to show what the line talks about, the way a person demonstrating it would: open the page, click to the right place, scroll to what matters, type into a search box if that is what the line describes.

Rules:
- Take a snapshot before each click so you use refs the page has now.
- Show, do not change. Never submit a form that saves, sends, buys, books, deletes, publishes or signs up for anything, and never accept a cookie banner's "accept all" unless nothing else closes it. Typing into a search box and pressing Enter is fine.
- Never type a password, a card number or anyone's personal details. If the page asks you to sign in, stop and say so in one line.
- Keep it short: what fits in under a minute and a half of video, usually 3 to 12 actions. Do not wander off the site.
- When the page shows what the line describes, stop and answer with one short line saying what the recording shows.`;

/** What the model is told for one take. */
export function rehearsalPrompt(request: Pick<TakeRequest, "line" | "url" | "notes">): string {
  return [
    `The line said over the recording: "${request.line.trim()}"`,
    `Start on: ${request.url}`,
    request.notes.trim() ? `Also: ${request.notes.trim()}` : "",
    "Open the start page first.",
  ]
    .filter(Boolean)
    .join("\n");
}

/** The browser tools the rehearsal may use. */
const REHEARSAL_TOOLS = [
  "browser_goto",
  "browser_snapshot",
  "browser_click",
  "browser_type",
  "browser_press",
  "browser_select",
  "browser_scroll",
  "browser_hover",
  "browser_back",
  "browser_wait",
] as const;

type ToolLike = {
  id: string;
  description: string;
  inputSchema?: unknown;
  execute?: (input: unknown, context: unknown) => Promise<unknown>;
};

/**
 * The step an action becomes, worked out before it runs (a ref only means something
 * against the snapshot taken before it). Null for an action that is not part of the path:
 * a snapshot, a wait, or a ref the snapshot did not give.
 */
export function stepOfAction(
  tool: string,
  input: Record<string, unknown>,
  refs: RefMap,
): WalkStep | null {
  const target = (key = "ref"): Target | null =>
    typeof input[key] === "string" ? targetOfRef(refs, input[key] as string) : null;
  switch (tool) {
    case "browser_goto":
      return typeof input.url === "string" ? { do: "goto", url: input.url } : null;
    case "browser_click": {
      const found = target();
      return found ? { do: "click", target: found } : null;
    }
    case "browser_hover": {
      const found = target();
      return found ? { do: "hover", target: found } : null;
    }
    case "browser_type": {
      const found = target();
      return found && typeof input.text === "string"
        ? { do: "type", target: found, text: input.text, clear: input.clear === true }
        : null;
    }
    case "browser_select": {
      const found = target();
      const label =
        typeof input.label === "string"
          ? input.label
          : typeof input.value === "string"
            ? input.value
            : null;
      return found && label !== null ? { do: "select", target: found, label } : null;
    }
    case "browser_press":
      return typeof input.key === "string" ? { do: "press", key: input.key } : null;
    case "browser_scroll":
      return input.direction === "up" || input.direction === "down"
        ? {
            do: "scroll",
            direction: input.direction,
            amount: typeof input.amount === "number" ? Math.round(input.amount) : 500,
          }
        : null;
    case "browser_back":
      return { do: "back" };
    default:
      return null;
  }
}

/**
 * The browser's tools, each writing down the step it made when it worked. Every call runs
 * in the pass's own browser session, whatever thread the model's call names.
 */
export function recordingTools(browser: PassBrowser, steps: WalkStep[], pages?: string[]) {
  const all = browser.getTools() as Record<string, ToolLike>;
  const tools: Record<string, unknown> = {};
  for (const name of REHEARSAL_TOOLS) {
    const original = all[name];
    if (!original?.execute) continue;
    const run = original.execute;
    tools[name] = createTool({
      id: name,
      description: original.description,
      inputSchema: original.inputSchema as z.ZodObject,
      execute: async (input, context) => {
        const refs = await refsOf(browser).catch(() => ({}) as RefMap);
        const step = stepOfAction(name, input as Record<string, unknown>, refs);
        const result = await run(input, {
          ...(context as object),
          agent: { ...((context as { agent?: object })?.agent ?? {}), threadId: THREAD },
        });
        if (step && ok(result) && steps.length < MAX_STEPS) {
          steps.push(step);
          // Where the browser is once the step is done, for finding a page by searching.
          if (pages)
            pages.push(
              await pageOf(browser)
                .then((page) => page.url())
                .catch(() => ""),
            );
        }
        return result;
      },
    });
  }
  return tools;
}

/** How the rehearsal reads Knowledge: the person's own sites and the team's. */
const KNOWLEDGE_NOTE = `Before opening a page, search Knowledge (knowledge_search) for what the line is about: the sites, products, docs and pages the person and their team have written down. The person's own pages and the team's pages are both searched. When Knowledge names the site or page, go there. Knowledge is read only here.`;

/** The person's own pages in a team: Memory's resource scope for their dashboard chats. */
const personScope = (person: string, organizationId: string) =>
  `resource:${person}~${organizationId}`;

/** An id that can name a scope: nothing that would reach into another scope's address. */
const plainId = (id: string | null | undefined): id is string =>
  Boolean(id) && !/[:~#\s]/.test(id as string);

/** Read-only Knowledge for a rehearsal: the Takewon guide, the person's pages and the team's. */
type RehearsalKnowledge = {
  tools: Record<string, unknown>;
  instructions: string;
  scopes: string[];
};
type KnowledgeFor = (
  organizationId: string,
  person: string | null,
) => Promise<RehearsalKnowledge | null>;

export const rehearsalKnowledge: KnowledgeFor = async (organizationId, person) => {
  if (!env.TOOL_KNOWLEDGE || !plainId(organizationId)) return null;
  // Loaded when used, so this file stays free of the knowledge store for its tests.
  const { chatKnowledge, GUIDE_SCOPE, teamScope } = await import("../lib/chat-knowledge");
  const { READ_ONLY_TOOLS } = await import("../lib/knowledge");
  return {
    tools: chatKnowledge.createTools(READ_ONLY_TOOLS) as Record<string, unknown>,
    instructions: chatKnowledge.getInstructions(READ_ONLY_TOOLS),
    scopes: [
      GUIDE_SCOPE,
      ...(plainId(person) ? [personScope(person, organizationId)] : []),
      teamScope(organizationId),
    ],
  };
};

const knowledgeFor: KnowledgeFor = rehearsalKnowledge;

// --- Sites in Knowledge --------------------------------------------------------------

export const siteRequest = z.object({
  organizationId: z.string().min(1).max(200),
  url: z
    .string()
    .max(2000)
    .refine((url) => /^https?:\/\/[^\s/]+\.[^\s]+/.test(url), "a web address"),
  /** What the site is, in the person's words. */
  about: z.string().max(500).default(""),
  /** Also put it in the team's Knowledge, for everyone on the team. */
  share: z.boolean().default(false),
});
type SiteRequest = z.infer<typeof siteRequest>;

/** The Knowledge page a site is kept on: one per site, so saving it again updates it. */
export function sitePage(site: Pick<SiteRequest, "url" | "about">) {
  const host = hostOf(site.url) || site.url;
  const about = site.about.trim();
  return {
    path: `sites/${host
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")}`,
    name: `Website: ${host}`,
    description: about ? `${host}: ${about}`.slice(0, 300) : `The website at ${host}.`,
    body: [
      `# Website: ${host}`,
      "",
      `Address: ${site.url}`,
      about ? `What it is: ${about}` : "",
      "",
      "Page recordings about this site, its products or its pages start here.",
    ]
      .filter((line, index, all) => line || all[index - 1])
      .join("\n"),
  };
}

type SiteWriter = (input: {
  scope: string;
  path: string;
  author: string;
  name: string;
  description: string;
  body: string;
}) => Promise<unknown>;

const writeToKnowledge: SiteWriter = async (input) => {
  const { chatKnowledge } = await import("../lib/chat-knowledge");
  return chatKnowledge.upsertPage(input);
};
let writeSite: SiteWriter = writeToKnowledge;

/** For tests: catch site writes instead of storing them. Pass nothing to undo. */
export function useSiteWriterForTests(write?: SiteWriter): void {
  writeSite = write ?? writeToKnowledge;
}

/**
 * Keeps a site in Knowledge: in the person's own pages, and the team's as well when they
 * share it. Answers the scopes written, none when Knowledge is off.
 */
export async function saveSite(site: SiteRequest, person: string | null): Promise<string[]> {
  if (!env.TOOL_KNOWLEDGE || !plainId(site.organizationId)) return [];
  const { teamScope } = await import("../lib/chat-knowledge");
  const scopes = [
    ...(plainId(person) ? [personScope(person, site.organizationId)] : []),
    ...(site.share || !plainId(person) ? [teamScope(site.organizationId)] : []),
  ];
  const page = sitePage(site);
  for (const scope of scopes) {
    await writeSite({ scope, author: `person:${person ?? "team"}`, ...page });
  }
  return scopes;
}

export async function rehearsalAgent(
  who: { organizationId: string; person: string | null },
  browser: PassBrowser,
  steps: WalkStep[],
  pages?: string[],
  instructions = REHEARSAL_INSTRUCTIONS,
  extraTools: Record<string, unknown> = {},
) {
  const knowledge = await knowledgeFor(who.organizationId, who.person).catch(() => null);
  return new Agent({
    id: "page-recording",
    name: "Page recording",
    description: "Works out the clicks for a page recording on a storyboard.",
    instructions: knowledge
      ? `${instructions}\n\n${KNOWLEDGE_NOTE}\n\n${knowledge.instructions}`
      : instructions,
    model: ({ requestContext }) => {
      const key = requestContext.get(TEAM_KEY);
      return onTeamKey(env.CHAT_MODEL, typeof key === "string" ? key : null);
    },
    tools: {
      ...recordingTools(browser, steps, pages),
      ...(knowledge?.tools ?? {}),
      ...extraTools,
    } as never,
    // Only the guide, this person's pages and this team's, whatever the call carries.
    ...(knowledge ? { scopes: () => knowledge.scopes } : {}),
  });
}

/** Works out the click path for a take. */
export async function rehearse(
  request: TakeRequest,
  teamKey: string | null,
  person: string | null = null,
): Promise<WalkStep[]> {
  const steps: WalkStep[] = [];
  const browser = makeBrowser({ aspect: request.aspect, profile: request.profile ?? null });
  try {
    const requestContext = new RequestContext();
    if (teamKey) requestContext.set(TEAM_KEY, teamKey);
    await (
      await rehearsalAgent({ organizationId: request.organizationId, person }, browser, steps)
    ).generate([{ role: "user", content: rehearsalPrompt(request) }], {
      requestContext,
      maxSteps: REHEARSAL_MAX_STEPS,
    });
  } finally {
    await browser.close().catch(() => undefined);
  }
  return pathFrom(steps, request.url);
}
