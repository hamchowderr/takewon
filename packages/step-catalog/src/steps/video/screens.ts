import { z } from "zod";
import { defineStep } from "../../define";

/**
 * Slides or camera, every few seconds (toolkit /v1/video/screens). Not a step people add:
 * Best Moments uses it to leave out moments on slides too crowded to read on a phone.
 */
export const videoScreens = defineStep({
  id: "video-screens",
  category: "video",
  title: "Find slides",
  description:
    "Says every few seconds whether a video shows a camera shot, a readable slide, or a slide too crowded to read on a phone.",
  endpoint: "/v1/video/screens",
  method: "POST",
  output: "json",
  results: {
    duration: "Length in seconds",
    every: "Seconds between frames looked at",
    frames: "Each frame with its time in seconds and its kind: camera, slide or busy_slide",
  },
  primaryInput: "media_url",
  input: z.object({
    media_url: z.string().url().describe("URL of the video"),
    every: z.number().min(0.5).max(60).optional().describe("Seconds between frames"),
    start: z.number().min(0).optional().describe("Second to start looking at"),
    end: z.number().positive().optional().describe("Second to stop looking at"),
    webhook_url: z.string().url().optional().describe("Callback URL for async job completion"),
    id: z.string().optional().describe("Custom identifier echoed back in the response"),
  }),
});
