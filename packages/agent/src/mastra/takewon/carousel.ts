import { createTool } from "@mastra/core/tools";
import { z } from "zod";
import { dash, dashFor, plainError } from "./convex";

/**
 * The agent's carousels: draw one from slides written as text, in the team's brand (or the
 * client's, when it is made from a client's file), and see how the drawing is going. Each
 * calls the same Convex function Edit Slides uses, as the person.
 */

type ToolCtx = { agent?: { resourceId?: string } } | undefined;
const userOf = (ctx: ToolCtx) => ctx?.agent?.resourceId;

type Progress =
  | { status: "drawing" }
  | { status: "failed"; error: string }
  | { status: "done"; itemId: string; shortIds: string[] };

/** The six looks, as the toolkit draws them (packages/step-catalog CAROUSEL_LAYOUTS). */
export const CAROUSEL_LOOKS = {
  headline: "Big bold words on your brand colour. Reads from across the room.",
  "frame-above": "A picture or frame from the video on top, the words underneath.",
  "full-bleed": "The picture fills the slide, with tall capital words over a soft shade.",
  notebook: "Ruled paper and a friendly rounded font, like notes from a lesson.",
  magazine: "A serif headline and a thin rule, like a page from a magazine.",
  "minimal-dark": "Light words on near black, with your colour as the only accent.",
} as const;
const layoutIds = Object.keys(CAROUSEL_LOOKS) as [
  keyof typeof CAROUSEL_LOOKS,
  ...(keyof typeof CAROUSEL_LOOKS)[],
];

function teamOf(ctx: ToolCtx) {
  const { client, session } = dashFor(userOf(ctx));
  if (!session.organizationId) throw new Error("No team is open on the dashboard.");
  return { client, session, organizationId: session.organizationId };
}

function reportOf(jobId: string, progress: Progress | null) {
  if (!progress) throw new Error("There is no such carousel for this team.");
  if (progress.status === "failed")
    return { jobId, status: "failed" as const, error: progress.error };
  if (progress.status === "drawing") return { jobId, status: "drawing" as const };
  return {
    jobId,
    status: "done" as const,
    files: progress.shortIds,
    link: `/library/${progress.itemId}`,
  };
}

const reportSchema = z.object({
  jobId: z.string().describe("Pass to check_carousel to see how it is going."),
  status: z.enum(["drawing", "failed", "done"]),
  error: z.string().optional(),
  files: z
    .array(z.string())
    .optional()
    .describe("The short IDs of each slide, then the PDF, then the zip of the slides."),
  link: z.string().optional(),
});

export const makeCarousel = createTool({
  id: "make_carousel",
  description: `Draw an Instagram or LinkedIn carousel from slides written as text, in the team's brand colour, font and logo. It joins the Library as one image per slide, a PDF for LinkedIn and a zip of the slides. Layouts: ${Object.entries(
    CAROUSEL_LOOKS,
  )
    .map(([id, about]) => `${id}: ${about}`)
    .join(" ")}.`,
  inputSchema: z.object({
    slides: z
      .string()
      .describe(
        "The slides, one block each with a blank line between. The first line is the title; start it with Hook:, Point:, List:, Quote:, Number: or CTA:. Lines starting with '- ' are list points; '— Name' under a quote says who said it; 'Picture: https://…' adds a picture.",
      ),
    layout: z.enum(layoutIds).optional().describe("The look. Leave out for headline."),
    size: z
      .enum(["4:5", "1:1"])
      .optional()
      .describe("4:5 (Instagram's tall) unless asked for square."),
    title: z.string().optional().describe("A short name for it in the Library."),
    name: z.string().optional().describe("The person's name, shown on the slides."),
    handle: z.string().optional().describe("Their handle, like @anaruiz."),
    from: z
      .string()
      .optional()
      .describe("The short ID of the file it sums up, like V12. Its client's brand is used."),
  }),
  outputSchema: reportSchema,
  execute: async (input, ctx) => {
    const { client, organizationId } = teamOf(ctx);
    try {
      let fromItemId: string | undefined;
      if (input.from) {
        const found = (await client.query(dash.library.library.byShortId, {
          organizationId,
          shortId: input.from,
        })) as { _id: string } | null;
        if (!found) throw new Error(`There is no file ${input.from} in the library.`);
        fromItemId = found._id;
      }
      const { jobId } = (await client.mutation(dash.style.carousels.makeFromText, {
        organizationId,
        slides: input.slides,
        ...(input.layout ? { layout: input.layout } : {}),
        ...(input.size ? { size: input.size } : {}),
        ...(input.title ? { title: input.title } : {}),
        ...(input.name ? { name: input.name } : {}),
        ...(input.handle ? { handle: input.handle } : {}),
        ...(fromItemId ? { fromItemId } : {}),
      })) as { jobId: string };
      return { jobId, status: "drawing" as const };
    } catch (caught) {
      throw new Error(plainError(caught));
    }
  },
});

export const checkCarousel = createTool({
  id: "check_carousel",
  description:
    "See how a carousel make_carousel started is going: still drawing, failed and why, or done with its files in the Library.",
  inputSchema: z.object({ jobId: z.string() }),
  outputSchema: reportSchema,
  execute: async (input, ctx) => {
    const { client } = teamOf(ctx);
    try {
      const progress = (await client.query(dash.style.carousels.progress, {
        jobId: input.jobId,
      })) as Progress | null;
      return reportOf(input.jobId, progress);
    } catch (caught) {
      throw new Error(plainError(caught));
    }
  },
});

export const carouselTools = {
  make_carousel: makeCarousel,
  check_carousel: checkCarousel,
};

export const CAROUSEL_INSTRUCTIONS = `- Carousels: when the person asks for an Instagram or LinkedIn carousel, write the slides yourself (from what they said, or from a transcript you have read) and draw it with make_carousel. Start with a hook slide that makes people swipe, keep each slide to one idea in few words, use 5 to 10 slides, and end with a CTA slide unless they say not to. When it sums up a file, pass the file's short ID as from, and use only what was said in it. It takes a minute: check_carousel tells you when it is done; then link it with the address it returned. To redo one, the person can use Edit Slides on any of its files. A Carousel From A Video automation makes one from every upload by itself.`;
