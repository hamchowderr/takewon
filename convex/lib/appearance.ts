import { v } from "convex/values";

/**
 * How one person likes the app to look, set from the customizer: accent color, body and
 * heading fonts, scale, corner radius, page layout, how the sidebar looks and folds, and
 * light or dark.
 * Each is one of a fixed list. A setting left unset is the app's own look.
 */
export const APPEARANCE_CHOICES = {
  color: [
    "default",
    "red",
    "orange",
    "amber",
    "yellow",
    "lime",
    "green",
    "emerald",
    "teal",
    "cyan",
    "sky",
    "blue",
    "indigo",
    "violet",
    "purple",
    "fuchsia",
    "pink",
    "rose",
  ],
  font: ["default", "inter", "roboto", "poppins", "montserrat", "pt-sans", "overpass-mono"],
  heading: [
    "default",
    "geist",
    "montserrat",
    "poppins",
    "plus-jakarta-sans",
    "outfit",
    "kumbh-sans",
    "hedvig-letters-serif",
  ],
  scale: ["default", "sm", "lg"],
  radius: ["default", "none", "sm", "md", "lg", "xl"],
  layout: ["full", "centered"],
  sidebar: ["inset", "sidebar", "floating"],
  fold: ["icon", "offcanvas"],
  mode: ["light", "dark"],
} as const;

export type AppearanceSetting = keyof typeof APPEARANCE_CHOICES;
export type Appearance = {
  [K in AppearanceSetting]: (typeof APPEARANCE_CHOICES)[K][number];
};

/** The app's own look: the first choice of each list. */
export const DEFAULT_APPEARANCE = Object.fromEntries(
  Object.entries(APPEARANCE_CHOICES).map(([setting, choices]) => [setting, choices[0]]),
) as Appearance;

/** As kept on a profile: only what the person changed. */
export const appearanceValidator = v.object({
  color: v.optional(v.string()),
  font: v.optional(v.string()),
  heading: v.optional(v.string()),
  scale: v.optional(v.string()),
  radius: v.optional(v.string()),
  layout: v.optional(v.string()),
  sidebar: v.optional(v.string()),
  fold: v.optional(v.string()),
  mode: v.optional(v.string()),
});

/** True when `value` is one of the choices for `setting`. */
export function isChoice<K extends AppearanceSetting>(
  setting: K,
  value: unknown,
): value is Appearance[K] {
  return (APPEARANCE_CHOICES[setting] as readonly unknown[]).includes(value);
}

/** A whole look from whatever was kept, with anything unknown or missing as the default. */
export function fullAppearance(
  kept: Partial<Record<AppearanceSetting, unknown>> | undefined,
): Appearance {
  const look: Record<string, string> = { ...DEFAULT_APPEARANCE };
  for (const setting of Object.keys(APPEARANCE_CHOICES) as AppearanceSetting[]) {
    const value = kept?.[setting];
    if (isChoice(setting, value)) look[setting] = value;
  }
  return look as Appearance;
}
