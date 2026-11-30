/**
 * Colours as the style setup reads them from a website or a guide: any way CSS can write
 * one is turned into a six-digit hex value, so the same colour written two ways counts once.
 */

const NAMED: Record<string, string> = {
  black: "#000000",
  white: "#ffffff",
  red: "#ff0000",
  green: "#008000",
  blue: "#0000ff",
  yellow: "#ffff00",
  orange: "#ffa500",
  purple: "#800080",
  pink: "#ffc0cb",
  gray: "#808080",
  grey: "#808080",
  navy: "#000080",
  teal: "#008080",
};

const hex2 = (n: number) =>
  Math.round(Math.max(0, Math.min(255, n)))
    .toString(16)
    .padStart(2, "0");

/** A colour as `#rrggbb`, or null when it is not one (or is see-through). */
export function normalizeColor(raw: string): string | null {
  const value = raw.trim().toLowerCase();
  if (NAMED[value]) return NAMED[value];
  let match = /^#([0-9a-f]{3,8})$/.exec(value);
  if (match) {
    const digits = match[1]!;
    if (digits.length === 3 || digits.length === 4) {
      if (digits.length === 4 && digits[3] !== "f") return null;
      return `#${digits[0]}${digits[0]}${digits[1]}${digits[1]}${digits[2]}${digits[2]}`;
    }
    if (digits.length === 6) return `#${digits}`;
    if (digits.length === 8) return digits.endsWith("ff") ? `#${digits.slice(0, 6)}` : null;
    return null;
  }
  match = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/.exec(
    value,
  );
  if (match) {
    const alpha = match[4];
    if (alpha !== undefined) {
      const a = alpha.endsWith("%") ? Number(alpha.slice(0, -1)) / 100 : Number(alpha);
      if (a < 1) return null;
    }
    return `#${hex2(Number(match[1]))}${hex2(Number(match[2]))}${hex2(Number(match[3]))}`;
  }
  return null;
}

/** Every colour written in a piece of text (CSS, HTML or a guide), in the order met. */
export function colorsIn(text: string): string[] {
  const found: string[] = [];
  const pattern = /#[0-9a-fA-F]{3,8}\b|rgba?\([^)]*\)/g;
  for (const match of text.matchAll(pattern)) {
    const color = normalizeColor(match[0]);
    if (color) found.push(color);
  }
  return found;
}

function channels(hex: string): [number, number, number] {
  return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as [number, number, number];
}

/** How bright a colour looks, 0 for black to 1 for white (WCAG relative luminance). */
export function luminance(hex: string): number {
  const [r, g, b] = channels(hex).map((c) =>
    c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4,
  ) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** How colourful a colour is, 0 for a grey to 1 for a pure hue. */
export function saturation(hex: string): number {
  const values = channels(hex);
  const max = Math.max(...values);
  const min = Math.min(...values);
  if (max === min) return 0;
  const light = (max + min) / 2;
  return (max - min) / (1 - Math.abs(2 * light - 1));
}

/** The contrast between two colours, 1 to 21 (WCAG). */
export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

/** Black or white, whichever reads better on a colour. */
export function textOn(hex: string): "#000000" | "#ffffff" {
  return contrast(hex, "#000000") >= contrast(hex, "#ffffff") ? "#000000" : "#ffffff";
}

export interface CountedColor {
  hex: string;
  count: number;
}

/** Colours counted, most used first. */
export function countColors(colors: string[]): CountedColor[] {
  const counts = new Map<string, number>();
  for (const color of colors) counts.set(color, (counts.get(color) ?? 0) + 1);
  return [...counts.entries()]
    .map(([hex, count]) => ({ hex, count }))
    .sort((a, b) => b.count - a.count || a.hex.localeCompare(b.hex));
}

/** How far a colour is from grey, 0 to 1: low for greys and pastels, high for strong hues. */
export function chroma(hex: string): number {
  const values = channels(hex);
  return Math.max(...values) - Math.min(...values);
}

/** Whether a colour is a brand hue rather than a near-white, near-black or grey. */
export function isBrandHue(hex: string): boolean {
  const light = luminance(hex);
  return saturation(hex) >= 0.35 && chroma(hex) >= 0.2 && light > 0.02 && light < 0.85;
}

/** Whether two colours are close enough to be the same colour to a viewer. */
export function nearColor(a: string, b: string): boolean {
  const [x, y] = [channels(a), channels(b)];
  return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]) < 0.08;
}
