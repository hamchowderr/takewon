import { createTool } from "@mastra/core/tools";
import { z } from "zod";
import { dash, dashFor, plainError } from "./convex";

/**
 * The agent's Style Library: find effects, styles and kits for a video, read one in full,
 * and draw one on a few seconds of the team's own video to see it. Each calls the same
 * Convex function the Effects page uses, as the person.
 */

type ToolCtx = { agent?: { resourceId?: string } } | undefined;
const userOf = (ctx: ToolCtx) => ctx?.agent?.resourceId;

function teamOf(ctx: ToolCtx) {
  const { client, session } = dashFor(userOf(ctx));
  if (!session.organizationId) throw new Error("No team is open on the dashboard.");
  return { client, organizationId: session.organizationId };
}

/** The kinds of entry, as the library names them (packages/style-library STYLE_KINDS). */
export const STYLE_KIND_WORDS = {
  piece: "motion graphics such as lower thirds, stat cards and callouts",
  transition: "moves from one shot to the next",
  camera_move: "zooms and pushes on the video",
  sound: "sound effects",
  caption_look: "how captions look",
  grade: "colour grades",
  motion_preset: "motion styles, a set of motion graphics that go together",
  edit_style: "edit styles, how a whole edit is paced and dressed",
  kit: "kits: caption, titles, transitions, sound, looks, end screen and more, ready to use",
} as const;
const kinds = Object.keys(STYLE_KIND_WORDS) as [
  keyof typeof STYLE_KIND_WORDS,
  ...(keyof typeof STYLE_KIND_WORDS)[],
];

const briefSchema = z.object({
  id: z.string(),
  name: z.string(),
  kind: z.string(),
  summary: z.string(),
  when_to_use: z.string(),
  owner: z.string(),
  draft: z.boolean(),
  can_preview: z.boolean(),
});

const link = (id: string) => `/effects/view?id=${encodeURIComponent(id)}`;

export const searchStyles = createTool({
  id: "search_styles",
  description: `Find effects, styles and kits in the team's Style Library: Takewon's own and the ones the team, its clients and the person saved. Best matches first, each with when to use it. Kinds: ${Object.entries(
    STYLE_KIND_WORDS,
  )
    .map(([kind, about]) => `${kind} (${about})`)
    .join(", ")}.`,
  inputSchema: z.object({
    query: z
      .string()
      .optional()
      .describe("Words to look for, like 'lower third' or 'calm podcast'. Leave out to list."),
    kind: z.enum(kinds).optional().describe("Only this kind."),
    limit: z.number().int().min(1).max(20).optional().describe("How many, 10 unless asked."),
  }),
  outputSchema: z.object({
    total: z.number().describe("How many match in all."),
    entries: z.array(briefSchema.extend({ link: z.string() })),
  }),
  execute: async (input, ctx) => {
    const { client, organizationId } = teamOf(ctx);
    try {
      const found = (await client.query(dash.styleLibrary.search, {
        organizationId,
        ...(input.query ? { query: input.query } : {}),
        ...(input.kind ? { kind: input.kind } : {}),
        ...(input.limit ? { limit: input.limit } : {}),
      })) as { total: number; entries: z.infer<typeof briefSchema>[] };
      return {
        total: found.total,
        entries: found.entries.map((entry) => ({ ...entry, link: link(entry.id) })),
      };
    } catch (caught) {
      throw new Error(plainError(caught));
    }
  },
});

export const getStyle = createTool({
  id: "get_style",
  description:
    "Read one effect, style or kit in full by the id search_styles gave: what it does, when to use it and when to leave it out, the words it is filled with, and whether it can be previewed.",
  inputSchema: z.object({ id: z.string().describe("Like builtin:piece/lower_third.") }),
  outputSchema: briefSchema.extend({
    when_not_to: z.string(),
    tags: z.array(z.string()),
    fields: z
      .array(z.object({ name: z.string(), kind: z.string(), needed: z.boolean() }))
      .optional(),
    no_preview_reason: z.string().optional(),
    link: z.string(),
  }),
  execute: async (input, ctx) => {
    const { client, organizationId } = teamOf(ctx);
    try {
      const entry = (await client.query(dash.styleLibrary.detail, {
        organizationId,
        id: input.id,
      })) as (z.infer<typeof briefSchema> & { when_not_to: string; tags: string[] }) | null;
      if (!entry) throw new Error(`There is no ${input.id} in the team's library.`);
      return { ...entry, link: link(entry.id) };
    } catch (caught) {
      throw new Error(plainError(caught));
    }
  },
});

type Preview = {
  status: "working" | "ready" | "failed";
  videoUrl: string | null;
  error: string | null;
  sourceName: string;
} | null;

const previewSchema = z.object({
  id: z.string(),
  status: z.enum(["working", "ready", "failed", "none"]),
  video: z.string().optional().describe("The preview to watch, when it is ready."),
  on: z.string().optional().describe("The upload it was drawn on."),
  error: z.string().optional(),
  link: z.string(),
});

function previewReport(id: string, preview: Preview) {
  if (!preview) return { id, status: "none" as const, link: link(id) };
  return {
    id,
    status: preview.status,
    on: preview.sourceName,
    ...(preview.videoUrl ? { video: preview.videoUrl } : {}),
    ...(preview.error ? { error: preview.error } : {}),
    link: link(id),
  };
}

export const previewStyle = createTool({
  id: "preview_style",
  description:
    "Draw an effect on 6 seconds of the team's newest video, so the person sees it on footage like theirs. Works for motion graphics, transitions, camera moves and sounds (get_style says can_preview). It takes about a minute: check_style_preview says when it is ready. Everyone on the team sees the preview on the effect's page.",
  inputSchema: z.object({ id: z.string().describe("The effect's id, from search_styles.") }),
  outputSchema: previewSchema,
  execute: async (input, ctx) => {
    const { client, organizationId } = teamOf(ctx);
    try {
      await client.mutation(dash.stylePreviews.make, { organizationId, id: input.id });
      return { id: input.id, status: "working" as const, link: link(input.id) };
    } catch (caught) {
      throw new Error(plainError(caught));
    }
  },
});

export const checkStylePreview = createTool({
  id: "check_style_preview",
  description:
    "See the latest preview of an effect: still drawing, failed and why, or ready with the video to watch.",
  inputSchema: z.object({ id: z.string() }),
  outputSchema: previewSchema,
  execute: async (input, ctx) => {
    const { client, organizationId } = teamOf(ctx);
    try {
      const preview = (await client.query(dash.stylePreviews.latest, {
        organizationId,
        id: input.id,
      })) as Preview;
      return previewReport(input.id, preview);
    } catch (caught) {
      throw new Error(plainError(caught));
    }
  },
});

export const styleTools = {
  search_styles: searchStyles,
  get_style: getStyle,
  preview_style: previewStyle,
  check_style_preview: checkStylePreview,
};

export const STYLE_INSTRUCTIONS = `- Style Library: when the person asks what effects, captions, transitions, sounds or kits there are, or which would suit a video, look with search_styles (and get_style for one in full) and suggest by when_to_use and when_not_to, never by guessing. Name each by its name and link it. When they want to see one, preview_style draws it on 6 seconds of their newest video; it takes a minute, and check_style_preview gives the video once it is ready. Effects that need pictures, caption looks, grades and kits can't be previewed yet: say so instead of trying.`;
