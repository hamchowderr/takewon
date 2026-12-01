import { blockSchema, TOOLKIT_SOUNDS, type ToolkitSound } from "@takewon/step-catalog";

import type { PieceBody, Place } from "./types";

/**
 * What the agent may draft for the Style Library: a new motion graphic written as its own
 * HTML block. A draft is checked here before it is saved, and the toolkit checks the block
 * again before it draws it. It waits as a draft until a person approves it.
 */

export const DRAFT_KINDS = ["piece"] as const;
export type DraftKind = (typeof DRAFT_KINDS)[number];

export const DRAFT_PLACES: Place[] = ["middle", "bottom", "side", "corner", "top"];

/** Who a draft is for: the whole team, or only the person who asked for it. */
export const DRAFT_FOR = ["team", "me"] as const;
export type DraftFor = (typeof DRAFT_FOR)[number];

/** How to write a block, for the agent and AI apps (the toolkit's docs/video/motion.md). */
export const BLOCK_GUIDE =
  "Write the effect as a block: a piece of HTML with one <style> at its top, animated with plain CSS (no scripts, no on… attributes, no video, audio, frames or forms) and fetching nothing (no web addresses, @import or url() links). {{field}} fills in a field; {{#list}}…{{item}}…{{/list}} repeats for each line of an items field. List each field with a kind: text, number, color (#rrggbb), font, image, logo or items, and a default where it helps; put only colour, font and number fields in the CSS, never words. Place each element yourself with position:absolute (left:var(--side) and bottom:var(--lt-bottom) keep it in the safe area at the bottom), not on :scope, which fills the frame. Use --u (1% of the frame's short side) for sizes, --accent, --text, --ink and --font for the team's brand, --side and --lt-bottom for safe margins, --d for its length and the .tall class for a vertical frame.";

export interface StyleDraft {
  kind: DraftKind;
  name: string;
  summary: string;
  whenToUse: string;
  whenNotTo?: string;
  tags?: string[];
  place?: Place;
  /** How long it shows, in seconds. */
  seconds?: number;
  /** A sound it plays as it comes in. */
  sound?: string | null;
  block: unknown;
}

/** What is saved for a draft that passes. */
export interface CheckedDraft {
  kind: DraftKind;
  name: string;
  summary: string;
  whenToUse: string;
  whenNotTo: string;
  tags: string[];
  body: PieceBody;
}

export type DraftCheck = { ok: true; draft: CheckedDraft } | { ok: false; reason: string };

const said = (value: unknown) => (typeof value === "string" ? value.trim() : "");

/** Anything a block could fetch or run (the toolkit's blocks.py refuses the same). */
const REMOTE =
  /(?:\b[a-z][a-z0-9+.-]*:)?\/\/|@import|javascript:|vbscript:|expression\s*\(|image-set\s*\(/i;
const SVG_NAMESPACE = /https?:\/\/www\.w3\.org\/[\w/.#-]*/gi;
const SCRIPT = /<\s*(script|iframe|object|embed|link|meta|base|form|video|audio)\b|\son[a-z]+\s*=/i;
const PLACEHOLDER = /\{\{\s*[#/]?\s*([a-z][a-z0-9_]*)\s*\}\}/g;

const SOUNDS = new Set<string>(TOOLKIT_SOUNDS);

/** Checks a draft the agent wrote, and puts it in the shape a saved entry keeps. */
export function checkDraft(input: StyleDraft): DraftCheck {
  if (!(DRAFT_KINDS as readonly string[]).includes(input.kind)) {
    return { ok: false, reason: "Only new motion graphics (kind piece) can be drafted for now." };
  }
  const name = said(input.name);
  if (!name || name.length > 60)
    return { ok: false, reason: "Give it a name of 60 letters or fewer." };
  const summary = said(input.summary);
  if (!summary || summary.length > 300) {
    return { ok: false, reason: "Say what it does in a sentence or two (300 letters or fewer)." };
  }
  const whenToUse = said(input.whenToUse);
  if (!whenToUse || whenToUse.length > 300) {
    return { ok: false, reason: "Say when to use it (300 letters or fewer)." };
  }
  const whenNotTo = said(input.whenNotTo).slice(0, 300);
  const tags = [...new Set((input.tags ?? []).map((tag) => said(tag).toLowerCase()))]
    .filter((tag) => tag && tag.length <= 30)
    .slice(0, 10);

  const parsed = blockSchema.safeParse(input.block);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return {
      ok: false,
      reason:
        `The block is not in a shape the toolkit draws: ${issue?.path.join(".") || "block"} ${issue?.message ?? ""}`.trim(),
    };
  }
  const block = parsed.data;
  const html = block.html;
  if (SCRIPT.test(html)) {
    return {
      ok: false,
      reason: "A block is HTML and CSS only: no scripts, frames, links or on… handlers.",
    };
  }
  if (REMOTE.test(html.replace(SVG_NAMESPACE, ""))) {
    return {
      ok: false,
      reason: "A block cannot fetch anything: no web addresses, @import or url() links.",
    };
  }
  if (!/<style[\s>]/i.test(html)) {
    return { ok: false, reason: "A block needs its animation in a <style> at its top." };
  }
  const declared = new Set(block.fields.map((field) => field.name));
  const unknown = [...html.matchAll(PLACEHOLDER)]
    .map((match) => match[1]!)
    .filter((field) => !declared.has(field));
  if (unknown.length) {
    return {
      ok: false,
      reason: `Add a field for each fill-in the HTML uses: ${[...new Set(unknown)].join(", ")}.`,
    };
  }

  const place = input.place && DRAFT_PLACES.includes(input.place) ? input.place : "middle";
  const seconds = Math.min(30, Math.max(0.5, input.seconds ?? block.seconds ?? 3));
  const sound = input.sound && SOUNDS.has(input.sound) ? (input.sound as ToolkitSound) : null;
  return {
    ok: true,
    draft: {
      kind: "piece",
      name,
      summary,
      whenToUse,
      whenNotTo,
      tags,
      body: {
        toolkit: { type: "block" },
        place,
        seconds,
        sound,
        inputs: [],
        block: { ...block, name, seconds, sound },
      },
    },
  };
}
