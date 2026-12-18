import { z } from "zod";
import { defineStep, type FileFacts, type StepDefinition, StepSetupError } from "./define";

/**
 * Hide a logo in the footage: blends away a logo that is part of the recording itself,
 * such as a venue's mark in a corner of a filmed talk. Run it before Follow the speaker or
 * any crop, so the hidden area stays where the logo was instead of sliding with the frame.
 */

type Option = { option: string; argument?: string | number };
const opt = (option: string, argument?: string | number): Option =>
  argument === undefined ? { option } : { option, argument };

const percent = (what: string) => z.number().min(0).max(100).describe(what);

export interface LogoBox {
  left: number;
  top: number;
  width: number;
  height: number;
}

/**
 * Turns a box given in percent of the frame into whole pixels FFmpeg's delogo takes.
 * delogo needs a border of picture around the box to blend from, so the box is kept at
 * least one pixel inside every edge.
 */
export function logoBoxPixels(box: LogoBox, frameWidth: number, frameHeight: number) {
  const x = Math.max(1, Math.floor((box.left / 100) * frameWidth));
  const y = Math.max(1, Math.floor((box.top / 100) * frameHeight));
  const w = Math.min(Math.ceil((box.width / 100) * frameWidth), frameWidth - 1 - x);
  const h = Math.min(Math.ceil((box.height / 100) * frameHeight), frameHeight - 1 - y);
  if (w < 1 || h < 1) {
    throw new StepSetupError(
      "The area to hide is outside the picture. Check its left, top, width and height.",
    );
  }
  return { x, y, w, h };
}

export const hideLogoStep = defineStep({
  id: "recipe-hide-logo",
  category: "recipe",
  title: "Hide a logo in the footage",
  description:
    "Blends away a logo that is part of the recording, such as a venue's mark in a corner, by filling its area from the picture around it. Give the area in percent of the frame. Put it before Follow the speaker or a crop, so the hidden area does not move.",
  endpoint: "/v1/ffmpeg/compose",
  method: "POST",
  output: "files",
  primaryInput: "video_url",
  readsFirst: ["video_url"],
  input: z.object({
    video_url: z.string().url().describe("The video"),
    left: percent("How far from the left the logo starts, in percent of the width"),
    top: percent("How far from the top the logo starts, in percent of the height"),
    width: percent("How wide the logo is, in percent of the width"),
    height: percent("How tall the logo is, in percent of the height"),
  }),
  toRequest: (b: LogoBox & { video_url: string }, facts: FileFacts) => {
    const video = facts.video_url;
    if (!video?.width || !video.height) {
      throw new StepSetupError(
        "The video's size could not be read, so the logo's area cannot be found in it.",
      );
    }
    const { x, y, w, h } = logoBoxPixels(b, video.width, video.height);
    return {
      inputs: [{ file_url: b.video_url }],
      filters: [{ filter: `[0:v]delogo=x=${x}:y=${y}:w=${w}:h=${h}[v]` }],
      outputs: [
        {
          options: [
            opt("-map", "[v]"),
            opt("-map", "0:a?"),
            opt("-c:v", "libx264"),
            opt("-crf", 21),
            opt("-preset", "veryfast"),
            opt("-c:a", "copy"),
            opt("-f", "mp4"),
          ],
        },
      ],
    };
  },
}) as unknown as StepDefinition;
