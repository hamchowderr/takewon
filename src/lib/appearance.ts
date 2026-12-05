import {
  APPEARANCE_CHOICES,
  type Appearance,
  type AppearanceSetting,
  DEFAULT_APPEARANCE,
  fullAppearance,
} from "@convex/lib/appearance";

export { APPEARANCE_CHOICES, DEFAULT_APPEARANCE, fullAppearance };
export type { Appearance, AppearanceSetting };

/**
 * A look is put on the page as attributes on <html> (`data-look-color="ocean-breeze"`),
 * which src/app/appearance.css turns into the app's colors, font, spacing and corners.
 * A setting at the app's own look has no attribute.
 *
 * The last look is also kept in this browser, so the script in the page's head can put it
 * on before anything is drawn and the page never flashes the app's own look first.
 */
export const LOOK_STORAGE_KEY = "takewon:look";

const ATTRIBUTE_PREFIX = "data-look-";
const SETTINGS = Object.keys(APPEARANCE_CHOICES) as AppearanceSetting[];

/** Puts a look on the page. */
export function applyAppearance(look: Appearance, root: HTMLElement = document.documentElement) {
  for (const setting of SETTINGS) {
    const name = `${ATTRIBUTE_PREFIX}${setting}`;
    if (look[setting] === DEFAULT_APPEARANCE[setting]) root.removeAttribute(name);
    else root.setAttribute(name, look[setting]);
  }
  // Dark is the .dark class shadcn's colors in globals.css answer to.
  root.classList.toggle("dark", look.mode === "dark");
  root.style.colorScheme = look.mode;
  // The phone's own bars (status bar, browser bar) take the page's background.
  // Next can leave more than one of these after moving between pages; each is set.
  for (const meta of root.ownerDocument.querySelectorAll('meta[name="theme-color"]')) {
    meta.setAttribute("content", THEME_COLOR[look.mode]);
  }
}

/** The page's background in each mode, for the phone's own bars (globals.css --background). */
export const THEME_COLOR = { light: "#ffffff", dark: "#0a0a0a" } as const;

/** Keeps a look in this browser for the next page load. The app's own look is forgotten. */
export function rememberAppearance(look: Appearance) {
  try {
    const changed = SETTINGS.some((setting) => look[setting] !== DEFAULT_APPEARANCE[setting]);
    if (changed) localStorage.setItem(LOOK_STORAGE_KEY, JSON.stringify(look));
    else localStorage.removeItem(LOOK_STORAGE_KEY);
  } catch {
    // Storage can be off (private windows). The look still arrives from the account.
  }
}

/**
 * Runs in the page's head before anything is drawn: puts the remembered look on <html>.
 * Only values on the lists are used, so nothing stored can inject anything.
 */
export const LOOK_HEAD_SCRIPT = `(function(){try{var c=${JSON.stringify(APPEARANCE_CHOICES)};var l=JSON.parse(localStorage.getItem(${JSON.stringify(LOOK_STORAGE_KEY)})||"null");if(!l)return;var d=${JSON.stringify(DEFAULT_APPEARANCE)};for(var k in c){var v=l[k];if(v!==d[k]&&c[k].indexOf(v)>-1)document.documentElement.setAttribute(${JSON.stringify(ATTRIBUTE_PREFIX)}+k,v)}if(l.mode==="dark"){document.documentElement.classList.add("dark");document.documentElement.style.colorScheme="dark";var m=document.querySelector('meta[name="theme-color"]');if(m)m.setAttribute("content",${JSON.stringify(THEME_COLOR.dark)})}}catch(e){}})();`;

/** Reads the look kept in this browser, for drawing the sidebar before the account answers. */
export function rememberedAppearance(): Appearance {
  try {
    return fullAppearance(JSON.parse(localStorage.getItem(LOOK_STORAGE_KEY) ?? "null") ?? {});
  } catch {
    return DEFAULT_APPEARANCE;
  }
}

type Option<K extends AppearanceSetting> = { value: Appearance[K]; label: string };

/**
 * Each theme color: Tailwind's 600 shade as oklch lightness, chroma and hue, and whether
 * text on it is dark. src/app/appearance.css draws with the same numbers (checked in
 * appearance.test.ts, along with the text contrast).
 */
export const ACCENTS: Record<
  Exclude<Appearance["color"], "default">,
  readonly [number, number, number, "light" | "dark"]
> = {
  red: [0.577, 0.245, 27.325, "light"],
  orange: [0.646, 0.222, 41.116, "dark"],
  amber: [0.666, 0.179, 58.318, "dark"],
  yellow: [0.681, 0.162, 75.834, "dark"],
  lime: [0.648, 0.2, 131.684, "dark"],
  green: [0.627, 0.194, 149.214, "dark"],
  emerald: [0.596, 0.145, 163.225, "dark"],
  teal: [0.6, 0.118, 184.704, "dark"],
  cyan: [0.609, 0.126, 221.723, "dark"],
  sky: [0.588, 0.158, 241.966, "dark"],
  blue: [0.546, 0.245, 262.881, "light"],
  indigo: [0.511, 0.262, 276.966, "light"],
  violet: [0.541, 0.281, 293.009, "light"],
  purple: [0.558, 0.288, 302.321, "light"],
  fuchsia: [0.591, 0.293, 322.896, "light"],
  pink: [0.592, 0.249, 0.584, "light"],
  rose: [0.586, 0.253, 17.585, "light"],
};

/** What each choice is called in the customizer, in the kit's order. */
export const COLOR_OPTIONS: readonly (Option<"color"> & { swatch: string })[] = [
  { value: "default", label: "Neutral", swatch: "oklch(0.205 0 0)" },
  ...APPEARANCE_CHOICES.color.slice(1).map((value) => {
    const [l, c, h] = ACCENTS[value as keyof typeof ACCENTS];
    return {
      value,
      label: value[0].toUpperCase() + value.slice(1),
      swatch: `oklch(${l} ${c} ${h})`,
    };
  }),
];

export const FONT_OPTIONS: readonly (Option<"font"> & { css: string })[] = [
  { value: "default", label: "Geist", css: "var(--font-geist-sans)" },
  { value: "inter", label: "Inter", css: "var(--font-inter)" },
  { value: "roboto", label: "Roboto", css: "var(--font-roboto)" },
  { value: "poppins", label: "Poppins", css: "var(--font-poppins)" },
  { value: "montserrat", label: "Montserrat", css: "var(--font-montserrat)" },
  { value: "pt-sans", label: "PT Sans", css: "var(--font-pt-sans)" },
  { value: "overpass-mono", label: "Overpass Mono", css: "var(--font-overpass-mono)" },
];

export const HEADING_OPTIONS: readonly (Option<"heading"> & { css: string })[] = [
  { value: "default", label: "Same as Font", css: "var(--app-font, var(--font-geist-sans))" },
  { value: "geist", label: "Geist", css: "var(--font-geist-sans)" },
  { value: "montserrat", label: "Montserrat", css: "var(--font-montserrat)" },
  { value: "poppins", label: "Poppins", css: "var(--font-poppins)" },
  { value: "plus-jakarta-sans", label: "Plus Jakarta Sans", css: "var(--font-plus-jakarta-sans)" },
  { value: "outfit", label: "Outfit", css: "var(--font-outfit)" },
  { value: "kumbh-sans", label: "Kumbh Sans", css: "var(--font-kumbh-sans)" },
  {
    value: "hedvig-letters-serif",
    label: "Hedvig Letters Serif",
    css: "var(--font-hedvig-letters-serif)",
  },
];

/** Smallest first; the app's own size sits in its place in the order. */
export const SCALE_OPTIONS: readonly Option<"scale">[] = [
  { value: "sm", label: "Small" },
  { value: "default", label: "Default" },
  { value: "lg", label: "Large" },
];

/** Squarest first, each with the corner it draws (the app's own is 0.625rem). */
export const RADIUS_OPTIONS: readonly (Option<"radius"> & { corner: string })[] = [
  { value: "none", label: "None", corner: "0rem" },
  { value: "sm", label: "Small", corner: "0.3rem" },
  { value: "md", label: "Medium", corner: "0.5rem" },
  { value: "default", label: "Default", corner: "0.625rem" },
  { value: "lg", label: "Large", corner: "1rem" },
  { value: "xl", label: "Extra Large", corner: "1.5rem" },
];

export const LAYOUT_OPTIONS: readonly Option<"layout">[] = [
  { value: "full", label: "Full" },
  { value: "centered", label: "Centered" },
];

export const SIDEBAR_OPTIONS: readonly Option<"sidebar">[] = [
  { value: "inset", label: "Card" },
  { value: "sidebar", label: "Edge" },
  { value: "floating", label: "Floating" },
];

export const MODE_OPTIONS: readonly Option<"mode">[] = [
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
];

export const FOLD_OPTIONS: readonly Option<"fold">[] = [
  { value: "icon", label: "Icons Only" },
  { value: "offcanvas", label: "Hidden" },
];

/** A random look, as the kit's Random button makes: every setting picked at random. */
export function randomAppearance(
  pick: (count: number) => number = (count) => Math.floor(Math.random() * count),
): Appearance {
  const look: Record<string, string> = {};
  for (const setting of Object.keys(APPEARANCE_CHOICES) as AppearanceSetting[]) {
    const choices = APPEARANCE_CHOICES[setting];
    look[setting] = choices[pick(choices.length)];
  }
  return look as Appearance;
}
