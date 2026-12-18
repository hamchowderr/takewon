import { colorsIn, countColors, normalizeColor } from "./colors";
import { cleanFontName } from "./fonts";
import {
  handleFromLink,
  NO_FINDINGS,
  pickColors,
  SOCIAL_PLATFORMS,
  type SocialPlatform,
  type StyleFindings,
} from "./findings";

/**
 * Reads a brand guide someone pastes: a DESIGN.md (the front-matter format design tools
 * and coding agents share), the YAML block at the end of Takewon's own guide, or a plain
 * written guide. No AI: the front matter is read exactly, and written guides by the hex
 * values and font names they name.
 */

type Yaml = string | Yaml[] | { [key: string]: Yaml };

/**
 * The small part of YAML a design file uses: nested keys by indent, plain or quoted
 * values, `[a, b]` lists, `{ a: b }` maps and `- item` lists. Anything else is skipped.
 */
export function readYaml(text: string): Record<string, Yaml> {
  const root: Record<string, Yaml> = {};
  const stack: { indent: number; node: Record<string, Yaml> | Yaml[] }[] = [
    { indent: -1, node: root },
  ];
  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i += 1) {
    const raw = lines[i]!;
    if (!raw.trim() || raw.trim().startsWith("#")) continue;
    const indent = raw.length - raw.trimStart().length;
    const line = raw.trim();
    while (stack.length > 1 && stack[stack.length - 1]!.indent >= indent) stack.pop();
    const parent = stack[stack.length - 1]!.node;
    if (line.startsWith("- ")) {
      if (Array.isArray(parent)) parent.push(scalar(line.slice(2)));
      continue;
    }
    const match = /^("[^"]+"|'[^']+'|[^:]+?)\s*:(?:\s+(.*))?$/.exec(line);
    if (!match || Array.isArray(parent)) continue;
    const key = unquote(match[1]!);
    const rest = match[2]?.trim();
    if (rest) {
      parent[key] = scalar(rest);
      continue;
    }
    const next = lines.slice(i + 1).find((one) => one.trim() && !one.trim().startsWith("#"));
    const child: Record<string, Yaml> | Yaml[] = next?.trim().startsWith("- ") ? [] : {};
    parent[key] = child;
    stack.push({ indent, node: child });
  }
  return root;
}

function unquote(value: string): string {
  const v = value.trim();
  return /^(["']).*\1$/.test(v) ? v.slice(1, -1) : v;
}

function scalar(value: string): Yaml {
  const v = value.trim();
  if (v.startsWith("[") && v.endsWith("]")) {
    return splitTop(v.slice(1, -1)).map(scalar);
  }
  if (v.startsWith("{") && v.endsWith("}")) {
    const map: Record<string, Yaml> = {};
    for (const part of splitTop(v.slice(1, -1))) {
      const at = part.indexOf(":");
      if (at > 0) map[unquote(part.slice(0, at))] = scalar(part.slice(at + 1));
    }
    return map;
  }
  return unquote(v.replace(/\s+#.*$/, ""));
}

function splitTop(text: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let quote: string | null = null;
  let current = "";
  for (const char of text) {
    if (quote) {
      if (char === quote) quote = null;
    } else if (char === '"' || char === "'") quote = char;
    else if (char === "[" || char === "{") depth += 1;
    else if (char === "]" || char === "}") depth -= 1;
    else if (char === "," && depth === 0) {
      parts.push(current.trim());
      current = "";
      continue;
    }
    current += char;
  }
  if (current.trim()) parts.push(current.trim());
  return parts;
}

const isMap = (value: Yaml | undefined): value is Record<string, Yaml> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const text = (value: Yaml | undefined): string | undefined =>
  typeof value === "string" && value.trim() ? value.trim() : undefined;

/** The YAML a guide holds: its front matter, or a fenced ```yaml block, or null. */
export function guideYaml(source: string): Record<string, Yaml> | null {
  const front = /^﻿?---\r?\n([\s\S]*?)\r?\n---/.exec(source);
  const fenced = /```ya?ml\r?\n([\s\S]*?)```/i.exec(source);
  const block = front?.[1] ?? fenced?.[1];
  if (!block) return null;
  const yaml = readYaml(block);
  return isMap(yaml.colors) || isMap(yaml.typography) || text(yaml.name) ? yaml : null;
}

/** What a pasted guide says about the brand. */
export function readGuide(source: string): StyleFindings {
  const yaml = guideYaml(source);
  const findings = yaml ? fromYaml(yaml) : fromProse(source);
  // Handles and links written anywhere in the guide count too.
  for (const match of source.matchAll(/https?:\/\/[^\s)>\]"']+/g)) {
    const found = handleFromLink(match[0]);
    if (found && !findings.handles[found.platform]) findings.handles[found.platform] = found.handle;
  }
  return findings;
}

type YamlMap = Record<string, Yaml>;

/** The guide's name, description, motto, logo and link. */
function yamlBasics(yaml: YamlMap, findings: StyleFindings) {
  const name = text(yaml.name);
  if (name) findings.name = name.slice(0, 80);
  const description = text(yaml.description);
  if (description) findings.description = description.slice(0, 300);
  const motto = text(yaml.motto) ?? text(yaml.tagline);
  if (motto) findings.motto = motto.slice(0, 120);
  const logo = text(yaml.logo);
  if (logo && /^https:\/\//.test(logo)) {
    findings.logo = logo;
    findings.logoCandidates = [logo];
  }
  const link = text(yaml.url) ?? text(yaml.website) ?? text(yaml.link);
  if (link && /^https?:\/\//.test(link)) findings.link = link;
}

/** Every colour the guide names, by its name. */
function yamlColors(colors: Yaml | undefined): { name: string; hex: string }[] {
  if (!isMap(colors)) return [];
  return Object.entries(colors).flatMap(([name, value]) => {
    const hex = typeof value === "string" ? normalizeColor(value) : null;
    return hex ? [{ name, hex }] : [];
  });
}

/** The heading and body fonts, from the roles the guide's typography names. */
function yamlFonts(typography: Yaml | undefined, fonts: StyleFindings["fonts"]) {
  if (!isMap(typography)) return;
  for (const [role, value] of Object.entries(typography)) {
    const family = isMap(value) ? (text(value.fontFamily) ?? text(value.font)) : text(value);
    const font = family ? cleanFontName(family.split(",")[0]!) : null;
    if (!font) continue;
    if (!fonts.heading && /display|headline|heading|title|h1/i.test(role)) fonts.heading = font;
    if (!fonts.body && /body|text|paragraph/i.test(role)) fonts.body = font;
  }
}

function fromYaml(yaml: YamlMap): StyleFindings {
  const findings: StyleFindings = structuredClone(NO_FINDINGS);
  yamlBasics(yaml, findings);
  const named = yamlColors(yaml.colors);
  findings.colors = pickColors(named, countColors(named.map(({ hex }) => hex)));
  yamlFonts(yaml.typography, findings.fonts);
  if (isMap(yaml.handles)) {
    for (const platform of SOCIAL_PLATFORMS) {
      const value = text(yaml.handles[platform]);
      if (value) findings.handles[platform as SocialPlatform] = value.replace(/^@/, "");
    }
  }
  if (isMap(yaml.voice) && Array.isArray(yaml.voice.never)) {
    findings.avoid = yaml.voice.never.map(text).filter((one): one is string => Boolean(one));
  }
  return findings;
}

/** A written guide: hex values with the word beside them, and lines that name fonts. */
function fromProse(source: string): StyleFindings {
  const findings: StyleFindings = structuredClone(NO_FINDINGS);
  const named: { name: string; hex: string }[] = [];
  for (const line of source.split(/\r?\n/)) {
    const colors = colorsIn(line);
    if (colors.length === 1)
      named.push({ name: line.replace(/#[0-9a-f]{3,8}/gi, " "), hex: colors[0]! });
    const font =
      /\b(heading|headline|display|title)s?\b[^:\n]*?\bfont\b[^:\n]*[:\-–]\s*([A-Z][\w .-]{1,40})/i.exec(
        line,
      ) ??
      /\bfont\b[^:\n]*\b(heading|headline|display|title)s?\b[^:\n]*[:\-–]\s*([A-Z][\w .-]{1,40})/i.exec(
        line,
      );
    if (font && !findings.fonts.heading)
      findings.fonts.heading = cleanFontName(font[2]!.trim()) ?? undefined;
    const body =
      /\b(body|text|paragraph)\b[^:\n]*?\bfont\b[^:\n]*[:\-–]\s*([A-Z][\w .-]{1,40})/i.exec(line) ??
      /\bfont\b[^:\n]*\b(body|text|paragraph)\b[^:\n]*[:\-–]\s*([A-Z][\w .-]{1,40})/i.exec(line);
    if (body && !findings.fonts.body)
      findings.fonts.body = cleanFontName(body[2]!.trim()) ?? undefined;
  }
  findings.colors = pickColors(named, countColors(colorsIn(source)));
  const heading = /^#\s+(.+)$/m
    .exec(source)?.[1]
    ?.replace(/\s*(brand\s+guide(lines)?|style\s+guide)\s*$/i, "")
    .trim();
  if (heading) findings.name = heading.slice(0, 80);
  for (const key of ["heading", "body"] as const)
    if (!findings.fonts[key]) delete findings.fonts[key];
  return findings;
}
