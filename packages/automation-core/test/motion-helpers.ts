import { NO_MOTION_SETUP, type MotionSetup, type Word } from "../src";

/** Words spoken one after another, 0.4 s each, from `start`. */
export function say(text: string, start = 0): Word[] {
  return text.split(" ").map((word, index) => ({
    text: word,
    start: Math.round((start + index * 0.4) * 1000) / 1000,
    end: Math.round((start + index * 0.4 + 0.35) * 1000) / 1000,
  }));
}

export const setup = (
  change: Partial<MotionSetup> = {},
  style: Partial<MotionSetup["style"]> = {},
): MotionSetup => ({
  ...NO_MOTION_SETUP,
  ...change,
  style: { ...NO_MOTION_SETUP.style, ...style },
});
