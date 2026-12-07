import { z } from "zod";
import { defineStep } from "../../define";

export const imageToVideo = defineStep({
  id: "image-to-video",
  category: "image",
  title: "Image to video",
  description:
    "Turns an existing still image (a photo, slide or thumbnail) into a video clip of a set length with a slow Ken Burns zoom. No AI is used; it does not animate what is in the picture. Output URL opens inline in browser.",
  endpoint: "/v1/image/transform/video",
  method: "POST",
  output: "file",
  primaryInput: "image_url",
  input: z.object({
    image_url: z.string().url().describe("URL of the image to convert to video"),
    length: z.number().min(0.1).max(400).optional().describe("Video length in seconds"),
    frame_rate: z.number().int().min(15).max(60).optional().describe("Frames per second"),
    zoom_speed: z.number().min(0).max(100).optional().describe("Ken Burns zoom speed (0 to 100)"),
    webhook_url: z.string().url().optional(),
    id: z.string().optional(),
  }),
});
