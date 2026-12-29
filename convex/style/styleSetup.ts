import {
  type CaptionLook,
  type CaptionSetup,
  getPreset,
  type LookProposal,
  MAX_EXAMPLE_VIDEOS,
  MOTION_BUSY,
  type MotionSetup,
  proposalFromExamples,
  proposalFromFindings,
  readSite,
  type StyleProposal,
  stylesheetLinks,
  tidyCaptionSetup,
  tidyMotionSetup,
} from "@takewon/automation-core";
import { ConvexError, v } from "convex/values";

import { internal } from "../_generated/api";
import { action, mutation, query } from "../_generated/server";
import { MANAGER_ROLES, requireMember } from "../lib/teamAuthz";
import { checkedKit, TEAM_OWNER, teamKit, withValue, writeKit } from "../lib/brandKits";
import { captionSetupOf } from "../lib/captions";
import { moveTeamCaptionKit } from "../lib/kitPicks";
import { motionSetupOf } from "../lib/motion";
import { outboundProblem } from "../lib/outbound";
import { DEFAULT_PARALLEL_JOBS } from "../lib/queue";
import { beginStudy } from "./looks";
import { captionLookValidator } from "../tables/validators";

/**
 * The style setup: reads a team's website (or a guide it pastes, read in the browser) and
 * proposes a brand, which the team looks at on a style board and saves. No AI is used to
 * read a website: the page and its stylesheets are read as text.
 */

const PAGE_BYTES = 2_000_000;
const SHEET_BYTES = 1_500_000;
const MOST_SHEETS = 6;
const MOST_REDIRECTS = 3;
const WAIT_MS = 8_000;

const refuse = (message: string) => new ConvexError({ code: "invalid_input", message });

/** An address as typed (`takewon.com`) made into a full one. */
export function siteAddress(typed: string): string {
  const value = typed.trim();
  if (!value) throw refuse("Type your website's address.");
  return /^https?:\/\//i.test(value) ? value : `https://${value}`;
}

/**
 * Fetches a public page as text, following a few redirects and checking every address on
 * the way, so a redirect can't send the backend into its own network.
 */
async function fetchText(
  address: string,
  most: number,
  accept: string,
): Promise<{ url: string; text: string }> {
  let url = address;
  for (let hop = 0; hop <= MOST_REDIRECTS; hop += 1) {
    const problem = outboundProblem(url);
    if (problem) throw refuse(problem);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), WAIT_MS);
    let response: Response;
    try {
      response = await fetch(url, {
        redirect: "manual",
        signal: controller.signal,
        headers: { accept, "user-agent": "Mozilla/5.0 (compatible; TakewonStyleSetup/1.0)" },
      });
    } catch {
      throw new ConvexError({
        code: "unreachable",
        message: `Couldn't open ${new URL(url).host}. Check the address, or paste your brand guide instead.`,
      });
    } finally {
      clearTimeout(timer);
    }
    if (response.status >= 300 && response.status < 400) {
      const next = response.headers.get("location");
      if (!next) break;
      url = new URL(next, url).href;
      continue;
    }
    if (!response.ok) {
      throw new ConvexError({
        code: "unreachable",
        message: `${new URL(url).host} answered ${response.status}. Try another page of the site, or paste your brand guide instead.`,
      });
    }
    return { url, text: await readCapped(response, most) };
  }
  throw new ConvexError({ code: "unreachable", message: "That address redirects too many times." });
}

async function readCapped(response: Response, most: number): Promise<string> {
  if (!response.body) return "";
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (size < most) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    size += value.byteLength;
  }
  await reader.cancel().catch(() => undefined);
  const joined = new Uint8Array(Math.min(size, most));
  let at = 0;
  for (const chunk of chunks) {
    const part = chunk.subarray(0, Math.max(0, joined.length - at));
    joined.set(part, at);
    at += part.byteLength;
  }
  return new TextDecoder().decode(joined);
}

/**
 * Reads a team's website and proposes a brand from it: logo, colours, fonts, social
 * accounts and the site's name. Nothing is saved. Owners and admins only.
 */
export const readWebsite = action({
  args: { organizationId: v.string(), url: v.string() },
  handler: async (
    ctx,
    args,
  ): Promise<{ proposal: StyleProposal; logoCandidates: string[]; url: string }> => {
    await ctx.runQuery(internal.library.storage.authorize, {
      organizationId: args.organizationId,
      managersOnly: true,
    });
    const page = await fetchText(
      siteAddress(args.url),
      PAGE_BYTES,
      "text/html,application/xhtml+xml",
    );
    const sheets = await Promise.all(
      stylesheetLinks(page.text, page.url)
        .slice(0, MOST_SHEETS)
        .map((sheet) =>
          fetchText(sheet, SHEET_BYTES, "text/css,*/*;q=0.1")
            .then((one) => one.text)
            // One stylesheet that won't load leaves the rest to read.
            .catch(() => ""),
        ),
    );
    const findings = readSite({ html: page.text, css: sheets, url: page.url });
    return {
      proposal: proposalFromFindings(findings, "website"),
      logoCandidates: findings.logoCandidates,
      url: page.url,
    };
  },
});

/**
 * Saves what the team picked on the style board: the team's brand kit (logo, colours,
 * fonts), a caption style used for every shape, and the motion preset and handle. The
 * caption style becomes the team's caption look, the same one the brand kit and Settings
 * show (lib/captions.ts). Each part is saved only when it is sent. Owners and admins only.
 */
export const apply = mutation({
  args: {
    organizationId: v.string(),
    brand: v.optional(
      v.object({
        logo: v.optional(v.string()),
        color: v.optional(v.string()),
        accent: v.optional(v.string()),
        background: v.optional(v.string()),
        text: v.optional(v.string()),
        heading: v.optional(v.string()),
        body: v.optional(v.string()),
      }),
    ),
    captionStyle: v.optional(v.object({ name: v.string(), look: captionLookValidator })),
    motion: v.optional(v.object({ preset: v.string(), busy: v.string(), handle: v.string() })),
  },
  handler: async (ctx, args) => {
    const { userId } = await requireMember(ctx, args.organizationId, MANAGER_ROLES);
    const changes: Record<string, unknown> = {};

    // The brand goes into the team's brand kit, keeping every part the board does not set.
    if (args.brand) {
      const saved = await teamKit(ctx, args.organizationId);
      let kit = saved;
      const paths = {
        logo: "logos.full",
        color: "colors.primary",
        accent: "colors.accent",
        background: "colors.background",
        text: "colors.text",
        heading: "fonts.heading",
        body: "fonts.body",
      } as const;
      for (const [key, path] of Object.entries(paths)) {
        const value = args.brand[key as keyof typeof paths]?.trim();
        if (value) kit = withValue(kit, path, value);
      }
      const checked = await checkedKit(ctx, args.organizationId, kit, saved);
      await writeKit(ctx, args.organizationId, TEAM_OWNER, checked, userId);
    }

    if (args.captionStyle) {
      // A caption kit picked on the team's brand kit would win over this style otherwise.
      await moveTeamCaptionKit(ctx, args.organizationId, userId);
      const setup = await captionSetupOf(ctx, args.organizationId);
      const name = args.captionStyle.name.trim();
      const styles = setup.styles.filter(
        (style) => style.name.toLowerCase() !== name.toLowerCase(),
      );
      const next: CaptionSetup = {
        ...setup,
        styles: [...styles, { name, look: args.captionStyle.look as CaptionLook }],
        byShape: { vertical: name, wide: name, square: name },
      };
      const tidied = tidyCaptionSetup(next);
      if (!tidied.ok) throw refuse(tidied.message);
      changes.captions = tidied.setup;
    }

    if (args.motion) {
      const preset = getPreset(args.motion.preset);
      if (!preset) throw refuse("Pick one of the preset styles.");
      if (!(MOTION_BUSY as readonly string[]).includes(args.motion.busy))
        throw refuse("Pick light, medium or busy.");
      const current = await motionSetupOf(ctx, args.organizationId);
      const tidied = tidyMotionSetup({
        ...current,
        preset: preset.id,
        style: { ...preset.style, busy: args.motion.busy as MotionSetup["style"]["busy"] },
        handle: args.motion.handle || current.handle,
      });
      if (!tidied.ok) throw refuse(tidied.message);
      changes.motion = tidied.setup;
    }

    if (Object.keys(changes).length === 0) return;
    // Read now: moving the team's caption kit may have made the row.
    const existing = await ctx.db
      .query("teamSettings")
      .withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId))
      .first();
    if (existing) await ctx.db.patch(existing._id, changes);
    else {
      await ctx.db.insert("teamSettings", {
        organizationId: args.organizationId,
        maxParallelJobs: DEFAULT_PARALLEL_JOBS,
        ...changes,
      });
    }
  },
});

// ---------------------------------------------------------------------------------------
// Example videos: up to three of the team's own videos, each studied the way Copy a Look
// studies one (looks.ts), side by side. automation-core read-videos.ts turns what was seen
// into the board.

/** Starts studying the example videos. Returns the set's id, which `examples` reads. */
export const studyExamples = mutation({
  args: { organizationId: v.string(), uploadIds: v.array(v.id("uploads")) },
  returns: v.string(),
  handler: async (ctx, args) => {
    const { userId } = await requireMember(ctx, args.organizationId, MANAGER_ROLES);
    const ids = [...new Set(args.uploadIds)];
    if (ids.length === 0) throw refuse("Pick at least one of your videos.");
    if (ids.length > MAX_EXAMPLE_VIDEOS) {
      throw refuse(`Pick up to ${MAX_EXAMPLE_VIDEOS} videos.`);
    }
    const uploads = [];
    for (const id of ids) {
      const upload = await ctx.db.get(id);
      if (!upload || upload.organizationId !== args.organizationId || upload.status !== "ready") {
        throw new ConvexError({
          code: "not_found",
          message: "That file is no longer in your uploads.",
        });
      }
      uploads.push(upload);
    }
    const batch = crypto.randomUUID();
    for (const upload of uploads) await beginStudy(ctx, upload, userId, batch);
    return batch;
  },
});

/**
 * How the example videos' studies are going, and the board once every one has finished
 * and at least one could be read.
 */
export const examples = query({
  args: { organizationId: v.string(), batch: v.string() },
  handler: async (ctx, args) => {
    await requireMember(ctx, args.organizationId, MANAGER_ROLES);
    const studies = (
      await ctx.db
        .query("lookStudies")
        .withIndex("by_style_setup_batch", (q) => q.eq("styleSetupBatch", args.batch))
        .take(MAX_EXAMPLE_VIDEOS)
    ).filter((study) => study.organizationId === args.organizationId);
    const videos = studies.map((study) => ({
      name: study.sourceName,
      status: study.status === "closed" ? ("failed" as const) : study.status,
      error: study.error ?? null,
    }));
    const finished = studies.length > 0 && studies.every((study) => study.status !== "working");
    const read = studies
      .filter((study) => study.status === "ready" && study.proposal)
      .map((study) => ({ name: study.sourceName, look: study.proposal as LookProposal }));
    return {
      videos,
      finished,
      proposal: finished && read.length > 0 ? proposalFromExamples(read) : null,
    };
  },
});
