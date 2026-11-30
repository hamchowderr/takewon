/**
 * # Transitions when videos are joined
 *
 * The Join Videos step can put a transition between the videos it joins. Each join is one
 * of these kinds, drawn by the toolkit with FFmpeg (a crossfade of the picture and the
 * sound over the same stretch); "cut" joins them as they are, and "dip" fades out to a
 * colour and back in. Keep the list in the toolkit's order: the toolkit checks the names.
 */

export const JOIN_TRANSITIONS = [
  "cut",
  "crossfade",
  "dissolve",
  "dip",
  "slide_left",
  "slide_right",
  "slide_up",
  "slide_down",
  "push_left",
  "push_up",
  "reveal_left",
  "wipe_left",
  "wipe_right",
  "smooth_left",
  "smooth_up",
  "whip",
  "zoom_through",
  "circle_open",
  "circle_close",
  "radial",
  "pixelate",
  "squeeze",
  "wind",
  "slice",
  "fade_grey",
] as const;
export type JoinTransitionType = (typeof JOIN_TRANSITIONS)[number];

/** How long a join takes, in seconds. */
export const JOIN_SECONDS = { least: 0.1, most: 2, usual: 0.5 } as const;

export interface JoinTransition {
  type: JoinTransitionType;
  duration?: number;
  /** For a dip, and the bars round a video of another shape. */
  color?: string;
}

/** Any value read as a join transition the toolkit takes, or null. */
export function joinTransitionOf(value: unknown): JoinTransition | null {
  const raw = (value ?? {}) as Record<string, unknown>;
  if (!JOIN_TRANSITIONS.includes(raw.type as JoinTransitionType)) return null;
  const out: JoinTransition = { type: raw.type as JoinTransitionType };
  const seconds = Number(raw.duration);
  if (raw.duration !== undefined && Number.isFinite(seconds)) {
    out.duration =
      Math.round(Math.min(JOIN_SECONDS.most, Math.max(JOIN_SECONDS.least, seconds)) * 100) / 100;
  }
  if (typeof raw.color === "string" && /^#[0-9a-f]{6}$/i.test(raw.color)) out.color = raw.color;
  return out;
}
