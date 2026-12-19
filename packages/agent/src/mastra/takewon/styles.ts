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
const STYLE_KIND_WORDS = {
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
  description: `Find effects, styles and kits in the team's Style Library: takewon's own and the ones the team, its clients and the person saved. Best matches first, each with when to use it. Kinds: ${Object.entries(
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
      const found = (await client.query(dash.style.styleLibrary.search, {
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
      const entry = (await client.query(dash.style.styleLibrary.detail, {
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
      await client.mutation(dash.style.stylePreviews.make, { organizationId, id: input.id });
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
      const preview = (await client.query(dash.style.stylePreviews.latest, {
        organizationId,
        id: input.id,
      })) as Preview;
      return previewReport(input.id, preview);
    } catch (caught) {
      throw new Error(plainError(caught));
    }
  },
});

/** How to write a block (the same words as packages/style-library BLOCK_GUIDE; the agent ships without workspace packages, and a test keeps the two equal). */
export const BLOCK_GUIDE =
  "Write the effect as a block: a piece of HTML with one <style> at its top, animated with plain CSS (no scripts, no on… attributes, no video, audio, frames or forms) and fetching nothing (no web addresses, @import or url() links). {{field}} fills in a field; {{#list}}…{{item}}…{{/list}} repeats for each line of an items field. List each field with a kind: text, number, color (#rrggbb), font, image, logo or items, and a default where it helps; put only colour, font and number fields in the CSS, never words. Place each element yourself with position:absolute (left:var(--side) and bottom:var(--lt-bottom) keep it in the safe area at the bottom), not on :scope, which fills the frame. Use --u (1% of the frame's short side) for sizes, --accent, --text, --ink and --font for the team's brand, --side and --lt-bottom for safe margins, --d for its length and the .tall class for a vertical frame.";
const PLACES = ["middle", "bottom", "side", "corner", "top"] as const;

export const draftStyle = createTool({
  id: "draft_style",
  description: `Save an HTML graphic template you write (a title card, lower third, label and so on, with fields the team fills in) to the team's Style Library when nothing in search_styles fits. It draws text, shapes and the team's own logo and pictures over their recordings; it does not create video or pictures. It is saved as a draft: it shows on the Effects page, where preview_style can draw it, and joins the library only once a team owner or admin approves it (a draft just for the person is theirs to approve). ${BLOCK_GUIDE}`,
  inputSchema: z.object({
    name: z.string().max(60).describe("In Title Case, our own words, never a real person's name."),
    summary: z.string().max(300).describe("What it does, in a sentence or two."),
    when_to_use: z.string().max(300),
    when_not_to: z.string().max(300).optional(),
    tags: z.array(z.string()).max(10).optional().describe("Lowercase words for search."),
    place: z.enum(PLACES).optional().describe("Where it sits."),
    seconds: z.number().min(0.5).max(30).optional().describe("How long it shows."),
    html: z.string().max(200_000).describe("The block's HTML, with its <style> at the top."),
    fields: z
      .array(
        z.object({
          name: z.string().describe("Lowercase, like title or price."),
          kind: z.enum(["text", "number", "color", "font", "image", "items", "logo"]).optional(),
          label: z.string().optional(),
          default: z.union([z.string(), z.number(), z.array(z.string())]).optional(),
          optional: z.boolean().optional(),
        }),
      )
      .max(40)
      .describe("Each {{field}} the HTML fills in."),
    for: z.enum(["team", "me"]).optional().describe("team unless it is only for the person."),
  }),
  outputSchema: z.object({
    id: z.string(),
    name: z.string(),
    status: z.string(),
    link: z.string(),
  }),
  execute: async (input, ctx) => {
    const { client, organizationId } = teamOf(ctx);
    try {
      const saved = (await client.mutation(dash.style.styleLibrary.draft, {
        organizationId,
        kind: "piece",
        name: input.name,
        summary: input.summary,
        whenToUse: input.when_to_use,
        ...(input.when_not_to ? { whenNotTo: input.when_not_to } : {}),
        ...(input.tags ? { tags: input.tags } : {}),
        ...(input.place ? { place: input.place } : {}),
        ...(input.seconds ? { seconds: input.seconds } : {}),
        block: { html: input.html, fields: input.fields },
        ...(input.for ? { for: input.for } : {}),
      })) as { id: string; name: string };
      return { ...saved, status: "draft", link: link(saved.id) };
    } catch (caught) {
      throw new Error(plainError(caught));
    }
  },
});

/** The choices an edit style is made of (packages/style-library edit-style-draft.ts). */
const PACES = ["gentle", "normal", "tight", "tightest"] as const;
const BROLL = ["none", "light", "medium", "busy"] as const;
const SOUNDS = ["off", "light", "heavy"] as const;
const SHAPES = ["vertical", "wide", "square"] as const;

export const draftEditStyle = createTool({
  id: "draft_edit_style",
  description:
    "Save a new edit style the person described, such as \"calm, warm, captions at the top, no sounds\", when none of the team's edit styles fits (search_styles with kind edit_style). An edit style sets the whole edit at once for the Edit In A Style step: how tight the cut is, the captions, a motion style, how much B-Roll, the colour, the sounds and music. It never holds the brand's colours, fonts or logo: those come from the brand kit when a video runs. It is saved as a draft that a team owner or admin approves on its page (a draft just for the person is theirs to approve).",
  inputSchema: z.object({
    name: z.string().max(60).describe("In Title Case, our own words, never a real person's name."),
    summary: z.string().max(300).describe("What the edit looks and sounds like, in a sentence."),
    when_to_use: z.string().max(300),
    when_not_to: z.string().max(300).optional(),
    filmed: z
      .string()
      .max(30)
      .optional()
      .describe("What it is filmed for, like Sit-down, Phone, Podcast or Any."),
    tags: z.array(z.string()).max(10).optional().describe("Lowercase words for search."),
    pace: z
      .enum(PACES)
      .optional()
      .describe("How tight the cut is: gentle keeps breaths, tightest cuts every pause."),
    captions: z
      .string()
      .optional()
      .describe(
        "none, team (the team's own caption style), Clean, Bold highlight, Karaoke, One word, or one of the team's caption styles by name. \"team\" unless the person says.",
      ),
    graphics: z
      .string()
      .optional()
      .describe(
        "A motion style's id from search_styles with kind motion_preset (like builtin:motion_preset/calm-creator), or none.",
      ),
    plan: z.boolean().optional().describe("Graphics planned by AI on the words said."),
    behind: z.boolean().optional().describe("Big words behind the speaker."),
    punch_ins: z.boolean().optional().describe("A punch-in on the speaker as each graphic lands."),
    broll: z.enum(BROLL).optional().describe("How often B-Roll cuts in."),
    broll_look: z.enum(["full", "window"]).optional(),
    grade: z
      .object({
        brightness: z.number().min(-0.3).max(0.3).optional(),
        contrast: z.number().min(0.6).max(1.6).optional().describe("1 is ordinary."),
        saturation: z
          .number()
          .min(0)
          .max(2)
          .optional()
          .describe("1 is ordinary, 0 black and white."),
        warmth: z.number().min(-1).max(1).optional().describe("Above 0 warmer, below cooler."),
      })
      .optional(),
    sounds: z.enum(SOUNDS).optional().describe("Whooshes and hits under the graphics."),
    music: z.boolean().optional().describe("A music bed from the brand kit, ducked under speech."),
    shapes: z.array(z.enum(SHAPES)).optional().describe("Only when it suits some shapes alone."),
    for: z.enum(["team", "me"]).optional().describe("team unless it is only for the person."),
  }),
  outputSchema: z.object({
    id: z.string(),
    name: z.string(),
    status: z.string(),
    link: z.string(),
  }),
  execute: async (input, ctx) => {
    const { client, organizationId } = teamOf(ctx);
    const { when_to_use, when_not_to, punch_ins, broll_look, ...rest } = input;
    const given = Object.fromEntries(
      Object.entries({
        ...rest,
        whenToUse: when_to_use,
        whenNotTo: when_not_to,
        punchIns: punch_ins,
        brollLook: broll_look,
      }).filter(([, value]) => value !== undefined),
    );
    try {
      const saved = (await client.mutation(dash.style.styleLibrary.draftEditStyle, {
        organizationId,
        ...given,
      })) as { id: string; name: string };
      return { ...saved, status: "draft", link: link(saved.id) };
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
  draft_style: draftStyle,
  draft_edit_style: draftEditStyle,
};

export const STYLE_INSTRUCTIONS = `- Style Library: when the person asks what effects, captions, transitions, sounds or kits there are, or which would suit a video, look with search_styles (and get_style for one in full) and suggest by when_to_use and when_not_to, never by guessing. Name each by its name and link it. When they want to see one, preview_style draws it on 6 seconds of their newest video; it takes a minute, and check_style_preview gives the video once it is ready. Effects that need pictures, caption looks, grades and kits can't be previewed yet: say so instead of trying. When nothing fits and the person wants a new motion graphic, draft_style saves an HTML graphic template you write (with fields the team fills in) as a draft; preview it, link its page and say a team owner or admin approves it there. When the person describes a whole edit (pace, captions, graphics, colour, sound) and no edit style fits, draft_edit_style saves it as a draft edit style the same way; name what you chose for each part.`;
