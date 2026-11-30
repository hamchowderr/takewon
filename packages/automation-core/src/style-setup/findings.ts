import { chroma, contrast, isBrandHue, luminance, nearColor, type CountedColor } from "./colors";

/** The social accounts a brand kit can hold, without the @. */
export const SOCIAL_PLATFORMS = [
  "youtube",
  "tiktok",
  "instagram",
  "linkedin",
  "x",
  "facebook",
  "threads",
] as const;
export type SocialPlatform = (typeof SOCIAL_PLATFORMS)[number];

/** The colours a brand kit holds, by the job each does. */
export interface BrandColors {
  primary?: string;
  accent?: string;
  background?: string;
  text?: string;
  /** Up to four more. */
  extra?: string[];
}

/**
 * What the style setup found in one place (a website, a guide, a set of answers), before
 * the team picks what to keep. Every field is optional: a source tells what it tells.
 */
export interface StyleFindings {
  name?: string;
  description?: string;
  /** The brand's own tagline when the guide gives one. */
  motto?: string;
  /** The best logo address found, and every other one, best first. */
  logo?: string;
  logoCandidates: string[];
  colors: BrandColors;
  fonts: { heading?: string; body?: string };
  handles: Partial<Record<SocialPlatform, string>>;
  link?: string;
  /** Words and claims the guide says never to use. */
  avoid: string[];
}

export const NO_FINDINGS: StyleFindings = {
  logoCandidates: [],
  colors: {},
  fonts: {},
  handles: {},
  avoid: [],
};

/** Role words in a colour's name (a CSS variable, a guide's key), strongest first. */
const ROLE_WORDS: Record<keyof Omit<BrandColors, "extra">, RegExp> = {
  primary: /(^|[-_ ])(primary|brand|signal|main)([-_ ]|$)/i,
  accent: /(^|[-_ ])(accent|secondary|highlight)([-_ ]|$)/i,
  background: /(^|[-_ ])(background|bg|paper|canvas|page|surface|base)([-_ ]|$)/i,
  text: /(^|[-_ ])(foreground|fg|ink|text|body|on-background)([-_ ]|$)/i,
};

/** Words that make a colour name a state, not a brand colour. */
const NOT_BRAND =
  /(error|danger|warning|success|info|destructive|bad|ok|hover|pressed|active|disabled|focus|ring|border|shadow|chart|mute|soft|wash|deep)/i;

/** The job a colour's name says it does, or null. */
export function roleOfName(name: string): keyof Omit<BrandColors, "extra"> | null {
  if (NOT_BRAND.test(name)) return null;
  for (const role of ["primary", "accent", "background", "text"] as const) {
    if (ROLE_WORDS[role].test(name)) return role;
  }
  return null;
}

/**
 * The brand colours from named colours (CSS variables, a guide's keys) and the colours
 * counted across the whole source. Names win; counting fills what names leave open.
 */
export function pickColors(
  named: { name: string; hex: string }[],
  counted: CountedColor[],
): BrandColors {
  const colors: BrandColors = {};
  for (const { name, hex } of named) {
    const role = roleOfName(name);
    if (!role || colors[role]) continue;
    if (role === "accent" && colors.primary && nearColor(hex, colors.primary)) continue;
    // A "primary" that is only grey or black is a UI kit's default, not the brand's hue.
    if ((role === "primary" || role === "accent") && !isBrandHue(hex)) continue;
    if (role === "primary" && !strongEnough(hex)) continue;
    if (role === "text" && !readableText(hex)) continue;
    colors[role] = hex;
  }
  const hues = counted.filter((one) => isBrandHue(one.hex)).map((one) => one.hex);
  if (!colors.primary) {
    const strong = hues.find(strongEnough);
    if (strong) colors.primary = strong;
  }
  if (colors.accent && colors.primary && nearColor(colors.accent, colors.primary))
    delete colors.accent;
  if (!colors.accent) {
    const other = hues.find((hex) => colors.primary && !nearColor(hex, colors.primary));
    if (other) colors.accent = other;
  }
  if (!colors.text) {
    const dark = counted.find((one) => luminance(one.hex) < 0.05);
    if (dark) colors.text = dark.hex;
  }
  if (!colors.background) {
    const light = counted.find((one) => luminance(one.hex) > 0.85);
    if (light) colors.background = light.hex;
  }
  // Text that can't be read on the background is not the text colour.
  if (colors.text && colors.background && contrast(colors.text, colors.background) < 4.5) {
    const readable = counted.find(
      (one) => readableText(one.hex) && contrast(one.hex, colors.background!) >= 4.5,
    );
    if (readable) colors.text = readable.hex;
    else delete colors.text;
  }
  const taken = Object.values(colors).filter((value): value is string => typeof value === "string");
  const extra = hues.filter((hex) => !taken.some((one) => nearColor(one, hex))).slice(0, 4);
  if (extra.length > 0) colors.extra = extra;
  return colors;
}

/**
 * Whether a colour can be the main one: buttons and highlighted words are drawn in it, so
 * a pale tint is passed over. Pure bright hues (a yellow, an orange) still count.
 */
function strongEnough(hex: string): boolean {
  const light = luminance(hex);
  return light <= 0.45 || (light <= 0.75 && chroma(hex) >= 0.6);
}

/** Whether a colour reads as text: near black, or near white on a dark site. */
function readableText(hex: string): boolean {
  const light = luminance(hex);
  return light < 0.06 || light > 0.8;
}

/** The account name in a link to a social profile, by platform. */
export function handleFromLink(href: string): { platform: SocialPlatform; handle: string } | null {
  let url: URL;
  try {
    url = new URL(href);
  } catch {
    return null;
  }
  const host = url.hostname.replace(/^(www\.|m\.)/, "").toLowerCase();
  const parts = url.pathname.split("/").filter(Boolean);
  const first = parts[0] ?? "";
  const clean = (value: string) => {
    const name = decodeURIComponent(value).replace(/^@/, "");
    return /^[A-Za-z0-9._-]{1,60}$/.test(name) ? name : null;
  };
  const make = (platform: SocialPlatform, value: string | undefined) => {
    const handle = value ? clean(value) : null;
    return handle ? { platform, handle } : null;
  };
  if (host === "youtube.com") {
    if (first.startsWith("@")) return make("youtube", first);
    if (first === "c" || first === "user") return make("youtube", parts[1]);
    return null;
  }
  if (host === "tiktok.com") return first.startsWith("@") ? make("tiktok", first) : null;
  if (host === "threads.net" || host === "threads.com") {
    return first.startsWith("@") ? make("threads", first) : null;
  }
  const skip = new Set([
    "share",
    "sharer",
    "sharer.php",
    "intent",
    "home",
    "p",
    "reel",
    "explore",
    "hashtag",
    "watch",
  ]);
  if (skip.has(first.toLowerCase())) return null;
  if (host === "instagram.com") return make("instagram", first);
  if (host === "x.com" || host === "twitter.com") return make("x", first);
  if (host === "facebook.com") return make("facebook", first);
  if (host === "linkedin.com") {
    if (first === "company" || first === "in") return make("linkedin", parts[1]);
    return null;
  }
  return null;
}
