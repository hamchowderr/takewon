import { z } from "zod";
import { defineStep } from "../../define";
import { JOIN_SECONDS, JOIN_TRANSITIONS } from "../../transitions";

const transition = z
  .object({
    type: z.enum(JOIN_TRANSITIONS).describe("How one video turns into the next"),
    duration: z
      .number()
      .min(JOIN_SECONDS.least)
      .max(JOIN_SECONDS.most)
      .optional()
      .describe("How long the transition takes, in seconds (0.5 when left out)"),
    color: z
      .string()
      .regex(/^#[0-9A-Fa-f]{6}$/)
      .optional()
      .describe("The colour a dip fades through, as #RRGGBB"),
  })
  .strict();

export const videoConcatenate = defineStep({
  id: "video-concatenate",
  category: "video",
  title: "Join videos",
  description:
    "Joins multiple videos into one continuous video in the order provided, with a cut or a transition (a crossfade, a slide, a whip, a dip to a colour and more) between them. Output URL opens inline in browser.",
  endpoint: "/v1/video/concatenate",
  method: "POST",
  output: "file",
  primaryInput: null,
  listInput: { field: "video_urls", itemKey: "video_url" },
  input: z.object({
    video_urls: z
      .array(
        z.object({
          video_url: z.string().url().describe("URL of a video to concatenate"),
          transition: transition
            .optional()
            .describe("The transition after this video, instead of the one for every join"),
        }),
      )
      .describe("Ordered list of videos to join"),
    transition: transition
      .optional()
      .describe("The transition at every join (a cut when left out)"),
    webhook_url: z.string().url().optional().describe("Webhook URL for async notification"),
    id: z.string().optional().describe("Custom job ID"),
  }),
});
