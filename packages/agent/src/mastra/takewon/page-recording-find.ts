import { createTool } from "@mastra/core/tools";
import { z } from "zod";
import { makeBrowser, pageOf, REHEARSAL_MAX_STEPS, TakeProblem } from "./page-recording-browser";
import {
  REHEARSAL_INSTRUCTIONS,
  rehearsalAgent,
  hostOf,
  saveSite,
  siteRequest,
} from "./page-recording-rehearse";
import { type WalkStep, MAX_STEPS } from "./walkthrough";
import { RequestContext } from "@mastra/core/request-context";
import { TEAM_KEY } from "./team-key";

// --- Finding the page ----------------------------------------------------------------

export const findRequest = z.object({
  organizationId: z.string().min(1).max(200),
  line: z.string().min(1).max(2000),
  notes: z.string().max(2000).default(""),
  aspect: z.enum(["16:9", "9:16", "1:1", "4:5"]).default("16:9"),
  profile: z.string().min(1).max(120).nullish(),
  /** Pages found before that the person did not want. */
  avoid: z.array(z.string().max(2000)).max(10).default([]),
  /** The video's other lines, so "his book" or "the docs" is read in its context. */
  script: z.string().max(4000).default(""),
  /** The site the person said the line is about, when the agent asked. Kept in Knowledge. */
  site: siteRequest.pick({ url: true, about: true, share: true }).nullish(),
});
type FindRequest = z.infer<typeof findRequest>;

type FoundPage = {
  /** The click path for the take, starting on the page found (the search left out). */
  steps: WalkStep[];
  url: string;
  title: string;
  /** A JPEG of where the clicks end, base64, for the person to check before recording. */
  preview: string | null;
};

const FIND_INSTRUCTIONS = `${REHEARSAL_INSTRUCTIONS}

No page address was given for this take, and there is no start page: you decide where to go. When Knowledge (the person's own pages or the team's) names the site or page the line is about, use it. Otherwise, when you know the site, open it directly. When you are not sure where the page is, use a search engine to find it. Prefer the site's own page (the company's or project's official site) over articles about it, and the newest version of a page when the line says latest or newest. Once on that site, show what the line describes as above.`;

/** What the model is told when it may ask which site, instead of guessing. */
const ASK_NOTE = `When the line is about a site, product or page that belongs to the person, their team or their client (it says our, my, we, us or the client's, say), or it only fits one particular business and does not name it, and neither Knowledge nor the notes say which site that is: do not guess and do not search for it. Call ask_which_site and stop. A line that names the site or product (Linear's changelog, say) needs no question.`;

/** The question a take shows when the agent cannot tell whose site the line is about. */
export const SITE_QUESTION =
  "Which site is this about? The line is about a site nothing names yet, such as your own or a client's. Give its address and the agent finds the page there.";

/** The finder's way to ask instead of guessing. Sets `asked` when the model calls it. */
export function askTool(asked: { yes: boolean }) {
  return {
    ask_which_site: createTool({
      id: "ask_which_site",
      description:
        "Ask the person which site the line is about. Only when the line is about their own or their team's site and Knowledge does not say which. Stop after calling it.",
      inputSchema: z.object({}),
      execute: async () => {
        asked.yes = true;
        return { asked: true, next: "Stop here. The person is asked which site it is." };
      },
    }),
  };
}

/** What the model is told when it has to find the page. */
export function findPrompt(
  request: Pick<FindRequest, "line" | "notes" | "avoid" | "site"> & { script?: string },
): string {
  const site = request.site;
  return [
    `The line said over the recording: "${request.line.trim()}"`,
    site
      ? `The person says the line is about this site: ${site.url}${site.about.trim() ? ` (${site.about.trim()})` : ""}. Find the page there.`
      : "No start page: open the page you judge right, or search for it.",
    request.script?.trim()
      ? `The rest of the video's script, for context (what it is about, whose site, product or book a line means):\n${request.script.trim()}`
      : "",
    request.notes.trim() ? `Also: ${request.notes.trim()}` : "",
    request.avoid.length
      ? `The person did not want these pages, so find a different one: ${request.avoid.join(", ")}`
      : "",
  ]
    .filter(Boolean)
    .join("\n");
}

/**
 * The take's path for a page the agent found: it starts on the site the agent ended on,
 * at the first page of the last stretch on that site. Anything before (a search, say) is
 * left out, so nothing about where to look is fixed in code. Null when no page was reached.
 */
export function pathOnSite(steps: WalkStep[], pages: string[]): WalkStep[] | null {
  const site = hostOf(pages[pages.length - 1] ?? "");
  if (!site) return null;
  let start = pages.length - 1;
  while (start > 0 && hostOf(pages[start - 1]) === site) start--;
  const landed = pages[start];
  if (!/^https?:/.test(landed)) return null;
  const rest = steps.slice(start + 1);
  const path: WalkStep[] = [{ do: "goto", url: landed }, ...rest];
  // A page that already shows it all still needs a moment on screen.
  if (!rest.length) path.push({ do: "pause", ms: 4000 });
  return path.slice(0, MAX_STEPS);
}

/** Finds the page for a take with no address by searching, without recording anything. */
export async function findPage(
  request: FindRequest,
  teamKey: string | null,
  person: string | null = null,
): Promise<FoundPage> {
  // The site the person named is kept for next time first, so it is there however this ends.
  if (request.site) {
    await saveSite({ organizationId: request.organizationId, ...request.site }, person).catch(
      (caught) => console.warn("[record] keeping the site in Knowledge failed", caught),
    );
  }
  const asked = { yes: false };
  const steps: WalkStep[] = [];
  const pages: string[] = [];
  const browser = makeBrowser({ aspect: request.aspect, profile: request.profile ?? null });
  let url = "";
  let title = "";
  let preview: string | null = null;
  try {
    const requestContext = new RequestContext();
    if (teamKey) requestContext.set(TEAM_KEY, teamKey);
    await (
      await rehearsalAgent(
        { organizationId: request.organizationId, person },
        browser,
        steps,
        pages,
        request.site ? FIND_INSTRUCTIONS : `${FIND_INSTRUCTIONS}\n\n${ASK_NOTE}`,
        request.site ? {} : askTool(asked),
      )
    ).generate([{ role: "user", content: findPrompt(request) }], {
      requestContext,
      maxSteps: REHEARSAL_MAX_STEPS,
    });
    const page = await pageOf(browser).catch(() => null);
    if (page) {
      url = page.url();
      title = (await page.title().catch(() => "")).slice(0, 300);
      const shot = await page.screenshot({ type: "jpeg", quality: 60 }).catch(() => null);
      preview = shot ? Buffer.from(shot).toString("base64") : null;
    }
  } finally {
    await browser.close().catch(() => undefined);
  }
  if (asked.yes) throw new TakeProblem(SITE_QUESTION, "need_site");
  const path = pathOnSite(steps, pages);
  if (!path || !/^https?:/.test(url)) {
    throw new TakeProblem(
      "The agent could not find a page for this line. Give the page's address, or say more about what to show.",
      "no_path",
    );
  }
  return { steps: path, url, title, preview };
}
