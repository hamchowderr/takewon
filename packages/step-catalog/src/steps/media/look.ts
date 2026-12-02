import { z } from "zod";
import { defineStep } from "../../define";

/**
 * The picture model (CLIP) on the toolkit. Not a step people add: the Content Library and
 * Add B-Roll use it to find footage by what it shows.
 */
export const mediaLook = defineStep({
  id: "media-look",
  category: "media",
  title: "Look at media",
  description:
    "Turns frames of a video, pictures and words into vectors with the CLIP picture model, so footage can be found by what it shows.",
  endpoint: "/v1/media/look",
  method: "POST",
  output: "json",
  results: {
    media: "The video's duration, width and height",
    frames: "Frames looked at, each with its time in seconds and how much of it is a face, 0 to 1",
    cuts: "When the picture changes shot, in seconds, when cuts were asked for",
    pictures: "Each picture given, with its url",
    texts: "Each text given",
  },
  primaryInput: null,
  input: z.object({
    media_url: z.string().url().optional().describe("URL of a video or picture to sample"),
    every: z.number().min(0.5).max(60).optional().describe("Seconds between sampled frames"),
    cuts: z.boolean().optional().describe("Also find the video's camera cuts"),
    frames: z
      .boolean()
      .optional()
      .describe("False skips the frames, when only the cuts are wanted"),
    image_urls: z.array(z.string().url()).max(60).optional().describe("Pictures to look at"),
    texts: z.array(z.string().max(1000)).max(200).optional().describe("Words to turn into vectors"),
    webhook_url: z.string().url().optional().describe("Callback URL for async job completion"),
    id: z.string().optional().describe("Custom identifier echoed back in the response"),
  }),
});
