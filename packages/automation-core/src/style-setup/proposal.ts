import type { Brand } from "../brand";
import type { CaptionLook } from "../captions";
import { getPreset } from "../motion-presets";
import type { MotionBusy } from "../motion-pieces";
import type { MotionLook } from "../motion-pieces";
import type { BrandColors, SocialPlatform, StyleFindings } from "./findings";

/** Where a value in the proposal came from, shown beside it on the style board. */
export type StyleSource = "website" | "guide" | "videos" | "questions" | "default";

export const SOURCE_WORDS: Record<StyleSource, string> = {
  website: "From your website",
  guide: "From your guide",
  videos: "From your example videos",
  questions: "From your answers",
  default: "takewon's starting choice",
};

// ---------------------------------------------------------------------------------------
// The four questions, for a team with no website or guide to read.

export const FEELS = ["calm", "bold", "premium", "playful"] as const;
export type Feel = (typeof FEELS)[number];
export const PACES = ["slow", "medium", "fast"] as const;
export type Pace = (typeof PACES)[number];
export const CAPTION_SIZES = ["small", "big", "one_word"] as const;
export type CaptionSize = (typeof CAPTION_SIZES)[number];

export interface StyleAnswers {
  feel: Feel;
  pace: Pace;
  captions: CaptionSize;
  /** The main colour, `#rrggbb`. */
  color: string;
}

export const STYLE_QUESTIONS = {
  feel: {
    question: "How should your videos feel?",
    options: {
      calm: { label: "Calm and clear", hint: "Advice, teaching, talking to camera" },
      bold: { label: "Bold and loud", hint: "Hooks, sales, big opinions" },
      premium: { label: "Polished", hint: "Brands, launches, interviews" },
      playful: { label: "Playful", hint: "Lifestyle, behind the scenes, humour" },
    },
  },
  pace: {
    question: "How fast should they move?",
    options: {
      slow: { label: "Slow", hint: "Few graphics, long shots" },
      medium: { label: "Medium", hint: "A graphic every so often" },
      fast: { label: "Fast", hint: "Something new every few seconds" },
    },
  },
  captions: {
    question: "How big should captions be?",
    options: {
      small: { label: "Small and tidy", hint: "A line at the bottom" },
      big: { label: "Big words", hint: "A few large words, the spoken one picked out" },
      one_word: { label: "One word at a time", hint: "One large word in the middle" },
    },
  },
  color: { question: "What is your main colour?" },
} as const;

const FEEL_PRESET: Record<Feel, string> = {
  calm: "calm-creator",
  bold: "bold-hook",
  premium: "premium-cinematic",
  playful: "hand-drawn",
};
const PACE_BUSY: Record<Pace, MotionBusy> = { slow: "light", medium: "medium", fast: "busy" };

// ---------------------------------------------------------------------------------------
// The proposal: one brand kit to look at on the style board, before anything is saved.

/**
 * What the style setup proposes, in the shape of a brand kit (thread "Add brand kits for
 * profiles, teams and clients"): logos, colours, fonts, a caption look, a motion style,
 * handles, a link and words to avoid, each with where it came from.
 */
export interface StyleProposal {
  name?: string;
  logo?: string;
  colors: Required<Pick<BrandColors, "primary" | "background" | "text">> &
    Pick<BrandColors, "accent" | "extra">;
  fonts: { heading: string; body: string };
  caption: CaptionLook;
  motion: { preset: string; look: MotionLook; busy: MotionBusy };
  handles: Partial<Record<SocialPlatform, string>>;
  link?: string;
  callToAction?: string;
  avoid: string[];
  sources: Partial<Record<ProposalField, StyleSource>>;
}

export type ProposalField =
  "name" | "logo" | "colors" | "fonts" | "caption" | "motion" | "handles" | "link";

/** Takewon's own choices where nothing else says otherwise. */
export const STYLE_DEFAULTS = {
  colors: { primary: "#5b3df5", background: "#ffffff", text: "#0b0b12" },
  fonts: { heading: "Archivo", body: "Geist" },
  preset: "clean-talking-head",
} as const;

/** A caption look for a size, in the brand's colour and font. */
export function captionLookFor(size: CaptionSize, color: string, font: string): CaptionLook {
  const base: CaptionLook = {
    font_family: font,
    line_color: "#FFFFFF",
    word_color: color.toUpperCase(),
    outline_color: "#000000",
    outline_width: 3,
    position: "bottom_center",
  };
  if (size === "small") {
    return {
      ...base,
      style: "classic",
      font_size: 64,
      max_words_per_line: 7,
      bold: false,
      all_caps: false,
      word_color: "#FFFFFF",
    };
  }
  if (size === "one_word") {
    return {
      ...base,
      style: "word_by_word",
      font_size: 120,
      max_words_per_line: 1,
      bold: true,
      all_caps: true,
      position: "middle_center",
    };
  }
  return {
    ...base,
    style: "highlight",
    font_size: 90,
    max_words_per_line: 4,
    bold: true,
    all_caps: false,
  };
}

export function motionFor(feel: Feel, pace: Pace): StyleProposal["motion"] {
  const preset = getPreset(FEEL_PRESET[feel]) ?? getPreset(STYLE_DEFAULTS.preset)!;
  return { preset: preset.id, look: preset.style.look, busy: PACE_BUSY[pace] };
}

/** The proposal from what was read (a website or a guide), with Takewon's defaults under it. */
export function proposalFromFindings(
  findings: StyleFindings,
  from: "website" | "guide",
): StyleProposal {
  const sources: StyleProposal["sources"] = {};
  const mark = (field: ProposalField, found: boolean) => {
    sources[field] = found ? from : "default";
  };
  const primary = findings.colors.primary ?? STYLE_DEFAULTS.colors.primary;
  const background = findings.colors.background ?? STYLE_DEFAULTS.colors.background;
  const text = findings.colors.text ?? STYLE_DEFAULTS.colors.text;
  mark("colors", Boolean(findings.colors.primary));
  const heading = findings.fonts.heading ?? findings.fonts.body ?? STYLE_DEFAULTS.fonts.heading;
  const body = findings.fonts.body ?? findings.fonts.heading ?? STYLE_DEFAULTS.fonts.body;
  mark("fonts", Boolean(findings.fonts.heading ?? findings.fonts.body));
  const proposal: StyleProposal = {
    colors: {
      primary,
      background,
      text,
      ...(findings.colors.accent ? { accent: findings.colors.accent } : {}),
      ...(findings.colors.extra?.length ? { extra: findings.colors.extra } : {}),
    },
    fonts: { heading, body },
    caption: captionLookFor("big", primary, body),
    // The clean preset suits most brands; the four questions or example videos change it.
    motion: (() => {
      const clean = getPreset(STYLE_DEFAULTS.preset)!;
      return { preset: clean.id, look: clean.style.look, busy: clean.style.busy };
    })(),
    handles: { ...findings.handles },
    avoid: [...findings.avoid],
    sources,
  };
  sources.caption = "default";
  sources.motion = "default";
  if (findings.name) {
    proposal.name = findings.name;
    sources.name = from;
  }
  if (findings.logo) {
    proposal.logo = findings.logo;
    sources.logo = from;
  }
  if (Object.keys(findings.handles).length > 0) sources.handles = from;
  if (findings.link) {
    proposal.link = findings.link;
    sources.link = from;
  }
  if (findings.motto) proposal.callToAction = findings.motto;
  return proposal;
}

/** The proposal from the four questions, kept on top of anything read before them. */
export function proposalFromAnswers(answers: StyleAnswers, base?: StyleProposal): StyleProposal {
  const fonts = base?.fonts ?? { ...STYLE_DEFAULTS.fonts };
  const colors = {
    ...(base?.colors ?? { ...STYLE_DEFAULTS.colors }),
    primary: answers.color.toLowerCase(),
  };
  return {
    ...(base ?? { handles: {}, avoid: [], sources: {} }),
    colors,
    fonts,
    caption: captionLookFor(answers.captions, colors.primary, fonts.body),
    motion: motionFor(answers.feel, answers.pace),
    sources: {
      ...(base?.sources ?? { fonts: "default" }),
      colors: "questions",
      caption: "questions",
      motion: "questions",
    },
  } as StyleProposal;
}

/** A colour problem in plain words, or null when it is a six-digit hex value. */
export function colorProblem(value: string): string | null {
  return /^#[0-9a-fA-F]{6}$/.test(value.trim()) ? null : "Use a hex value such as #5B3DF5.";
}

/**
 * What saving a proposal changes today: the team's brand (logo, colour, font), a caption
 * style named after the brand, and the motion preset and handle. When brand kits land,
 * the proposal is saved as the kit itself.
 */
export function teamChangesOf(proposal: StyleProposal): {
  brand: Pick<Brand, "logo" | "color" | "font">;
  captionStyle: { name: string; look: CaptionLook };
  motion: { preset: string; busy: MotionBusy; handle: string };
} {
  const handle =
    proposal.handles.tiktok ??
    proposal.handles.instagram ??
    proposal.handles.youtube ??
    proposal.handles.x;
  return {
    brand: {
      ...(proposal.logo && /^https:\/\//.test(proposal.logo) ? { logo: proposal.logo } : {}),
      color: proposal.colors.primary.toUpperCase(),
      font: proposal.fonts.body,
    },
    captionStyle: { name: captionStyleName(proposal.name), look: proposal.caption },
    motion: {
      preset: proposal.motion.preset,
      busy: proposal.motion.busy,
      handle: handle ? `@${handle}` : "",
    },
  };
}

/** The saved caption style's name: the brand's, or "Brand". */
export function captionStyleName(name: string | undefined): string {
  const clean = name
    ?.replace(/[^A-Za-z0-9 ._-]/g, "")
    .trim()
    .slice(0, 34)
    .trim();
  return clean ? `${clean} brand` : "Brand";
}
