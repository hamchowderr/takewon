import { colorsIn, countColors, isBrandHue, normalizeColor } from "./colors";
import { firstFont, googleFontsIn } from "./fonts";
import {
  type BrandColors,
  handleFromLink,
  pickColors,
  type SocialPlatform,
  type StyleFindings,
} from "./findings";

/**
 * Reads a website's brand with plain code, no AI: the way Canva's Brand Kit Builder and
 * Google's Pomelli start from a web address. The page and its stylesheets are fetched by
 * the backend; this only reads the text they hold.
 */

/** The stylesheets a page links to, as full addresses, in page order. */
export function stylesheetLinks(html: string, pageUrl: string): string[] {
  const links: string[] = [];
  for (const tag of tagsNamed(html, "link")) {
    const rel = attr(tag, "rel")?.toLowerCase() ?? "";
    const href = attr(tag, "href");
    if (!href || !rel.split(/\s+/).includes("stylesheet")) continue;
    const full = resolve(decodeEntities(href), pageUrl);
    if (full) links.push(full);
  }
  return links;
}

/** Everything the style setup reads from a page and its stylesheets. */
export function readSite(input: { html: string; css: string[]; url: string }): StyleFindings {
  const { html, url } = input;
  const inlineCss = [...html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)].map((m) => m[1]!);
  const styleAttrs = [...html.matchAll(/\sstyle\s*=\s*"([^"]*)"/gi)].map((m) => m[1]!);
  const css = [...input.css, ...inlineCss].join("\n");
  const metas = tagsNamed(html, "meta");
  const meta = (key: string) =>
    metas.find((tag) => (attr(tag, "property") ?? attr(tag, "name"))?.toLowerCase() === key) ??
    null;
  const content = (key: string) => {
    const tag = meta(key);
    const value = tag ? attr(tag, "content")?.trim() : undefined;
    return value ? decodeEntities(value) : undefined;
  };

  const vars = customProperties(css);
  const title = /<title[^>]*>([^<]*)<\/title>/i.exec(html)?.[1];
  const name =
    content("og:site_name") ??
    content("application-name") ??
    (title
      ? decodeEntities(title)
          .split(/\s[|:–—-]\s/)[0]!
          .trim()
      : undefined);
  const findings: StyleFindings = {
    logoCandidates: logoCandidates(html, url, name),
    colors: siteColors(css, styleAttrs.join(";"), vars, content("theme-color")),
    fonts: siteFonts(html, css, vars),
    handles: siteHandles(html, url),
    avoid: [],
  };
  findings.logo = findings.logoCandidates[0];
  if (name) findings.name = name.slice(0, 80);
  const description = content("description") ?? content("og:description");
  if (description) findings.description = description.slice(0, 300);
  try {
    findings.link = new URL(url).origin;
  } catch {
    // Left out when the address cannot be read.
  }
  return findings;
}

/** `--name: value` pairs across the CSS, the first value of each name kept. */
function customProperties(css: string): Map<string, string> {
  const vars = new Map<string, string>();
  for (const match of css.matchAll(/(--[A-Za-z0-9_-]+)\s*:\s*([^;{}]+)/g)) {
    const name = match[1]!;
    if (!vars.has(name)) vars.set(name, match[2]!.trim());
  }
  return vars;
}

/** A value with its `var(--x)` references filled in, a few levels deep. */
function withVars(value: string, vars: Map<string, string>, depth = 0): string {
  if (depth > 4 || !value.includes("var(")) return value;
  const filled = value.replace(
    /var\(\s*(--[A-Za-z0-9_-]+)\s*(?:,\s*([^)]*))?\)/g,
    (_, name: string, fallback?: string) => vars.get(name) ?? fallback ?? "",
  );
  return withVars(filled, vars, depth + 1);
}

function siteColors(
  css: string,
  inline: string,
  vars: Map<string, string>,
  themeColor: string | undefined,
): BrandColors {
  const named: { name: string; hex: string }[] = [];
  const theme = themeColor ? normalizeColor(themeColor) : null;
  if (theme && isBrandHue(theme)) named.push({ name: "primary", hex: theme });
  for (const [name, value] of vars) {
    const hex = normalizeColor(withVars(value, vars));
    if (hex) named.push({ name: name.replace(/^--(color-)?/, ""), hex });
  }
  // Count what the page paints with: declared colours, not the variable table itself.
  const used = [
    ...css.matchAll(
      /(?<![-\w])(color|background(?:-color)?|fill|stroke|border-color)\s*:\s*([^;{}]+)/gi,
    ),
  ]
    .map((m) => withVars(m[2]!, vars))
    .join(" ");
  return pickColors(named, countColors([...colorsIn(used), ...colorsIn(inline)]));
}

type Fonts = StyleFindings["fonts"];
const HEADING_SELECTOR = /(^|[\s,])(h1|h2|\.?display|\.?headline|\.?heading|\.?title)\b/;
const BODY_SELECTOR = /(^|[\s,])(body|html|:root)\b/;

/**
 * Fonts set in the stylesheet's rules: each counts once toward the most used, and the first
 * on a heading or on the page itself is taken as the heading or body font.
 */
function fontsFromRules(css: string, vars: Map<string, string>, fonts: Fonts): string[] {
  const used: string[] = [];
  for (const match of css.matchAll(/([^{}]*)\{([^{}]*)\}/g)) {
    const selector = match[1]!.trim().toLowerCase();
    const family = /(?:^|;|\s)font-family\s*:\s*([^;]+)/i.exec(match[2]!)?.[1];
    if (!family || selector.startsWith("@font-face")) continue;
    const name = firstFont(withVars(family, vars));
    if (!name) continue;
    used.push(name);
    if (!fonts.heading && HEADING_SELECTOR.test(selector)) fonts.heading = name;
    if (!fonts.body && BODY_SELECTOR.test(selector)) fonts.body = name;
  }
  return used;
}

/** Variables named for the job: --font-heading, --display, --font-body, --text. */
function fontsFromVars(vars: Map<string, string>, fonts: Fonts): void {
  for (const [name, value] of vars) {
    if (!/font|display|heading|headline|title|text|body|sans|serif/i.test(name)) continue;
    const font = firstFont(withVars(value, vars));
    if (!font) continue;
    if (!fonts.heading && /(heading|display|headline|title)/i.test(name)) fonts.heading = font;
    if (!fonts.body && /(body|sans|regular|base|(^|-)text$|family)/i.test(name)) fonts.body = font;
  }
}

/** Fonts in order of use; a Google Fonts link counts twice. */
function rankFonts(used: readonly string[], html: string): string[] {
  const counts = new Map<string, number>();
  const add = (name: string, weight: number) => counts.set(name, (counts.get(name) ?? 0) + weight);
  for (const name of used) add(name, 1);
  for (const tag of tagsNamed(html, "link")) {
    const href = attr(tag, "href");
    if (href) for (const family of googleFontsIn(decodeEntities(href))) add(family, 2);
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([name]) => name);
}

function siteFonts(html: string, css: string, vars: Map<string, string>): Fonts {
  const fonts: Fonts = {};
  const used = fontsFromRules(css, vars, fonts);
  fontsFromVars(vars, fonts);
  const ranked = rankFonts(used, html);
  fonts.body ??= ranked[0];
  fonts.heading ??= ranked.find((name) => name !== fonts.body) ?? fonts.body;
  if (!fonts.heading) delete fonts.heading;
  if (!fonts.body) delete fonts.body;
  return fonts;
}

type Scored = { href: string | undefined; score: number };

/** Whether a picture names the brand: its alt text, file name or class holds a brand word. */
function ownHintFor(words: readonly string[]): (tag: string) => boolean {
  return (tag) => {
    // The alt text and the file's own name, not the whole address: a brand's CDN often
    // carries its name in front of every picture it serves.
    const file = (attr(tag, "src") ?? "").split("?")[0]!.split("/").pop() ?? "";
    const hint = `${attr(tag, "alt") ?? ""} ${file} ${attr(tag, "class") ?? ""}`.toLowerCase();
    return words.some((word) => hint.includes(word));
  };
}

/** In the header: a picture that names the brand, or else the first one called a logo
 * (later ones are often menus showing customers' logos). */
function headerLogos(html: string, ownHint: (tag: string) => boolean): Scored[] {
  const header = /<(header|nav)\b[\s\S]*?<\/\1>/i.exec(html)?.[0] ?? "";
  const images = tagsNamed(header, "img");
  const found: Scored[] = [];
  const named = images.find(ownHint);
  if (named) found.push({ href: attr(named, "src"), score: 95 });
  const firstLogo = images.find((tag) =>
    /logo/i.test(`${attr(tag, "alt") ?? ""} ${attr(tag, "class") ?? ""} ${attr(tag, "src") ?? ""}`),
  );
  if (firstLogo) found.push({ href: attr(firstLogo, "src"), score: 90 });
  return found;
}

/** Anywhere on the page: a picture called a logo that also names the brand. */
function pageLogos(html: string, ownHint: (tag: string) => boolean): Scored[] {
  return tagsNamed(html, "img")
    .filter((tag) => {
      const hint = `${attr(tag, "alt") ?? ""} ${attr(tag, "class") ?? ""} ${attr(tag, "id") ?? ""} ${attr(tag, "src") ?? ""}`;
      return /logo/i.test(hint) && ownHint(tag);
    })
    .map((tag) => ({ href: attr(tag, "src"), score: 85 }));
}

/** How good a page icon is as a logo: SVG best, then touch icons, plain icons, ICO last. */
function iconScore(rel: string, type: string, href: string | undefined): number | null {
  if (rel.includes("apple-touch-icon")) return 70;
  if (rel.split(/\s+/).includes("icon")) {
    if (type.includes("svg") || /\.svg(\?|$)/i.test(href ?? "")) return 75;
    return /\.ico(\?|$)/i.test(href ?? "") ? 30 : 60;
  }
  return rel === "mask-icon" ? 50 : null;
}

function linkIcons(html: string): Scored[] {
  const found: Scored[] = [];
  for (const tag of tagsNamed(html, "link")) {
    const href = attr(tag, "href");
    const score = iconScore(attr(tag, "rel")?.toLowerCase() ?? "", attr(tag, "type") ?? "", href);
    if (score !== null) found.push({ href, score });
  }
  return found;
}

function logoCandidates(html: string, pageUrl: string, brandName: string | undefined): string[] {
  // A picture named "logo" is often someone else's (a customer, a platform). Only one in
  // the header, or one that names the brand, is taken as the brand's own.
  const ownHint = ownHintFor(brandWords(brandName, pageUrl));
  const ranked = [...headerLogos(html, ownHint), ...pageLogos(html, ownHint), ...linkIcons(html)]
    .map(({ href, score }) => ({
      url: href ? resolve(decodeEntities(href), pageUrl) : null,
      score,
    }))
    .filter(
      (one): one is { url: string; score: number } => !!one.url && !one.url.startsWith("data:"),
    );
  const seen = new Set<string>();
  return ranked
    .sort((a, b) => b.score - a.score)
    .map((one) => one.url)
    .filter((url) => (seen.has(url) ? false : (seen.add(url), true)))
    .slice(0, 6);
}

/** Lower-case words a brand's own logo file or alt text would hold: its name and domain. */
function brandWords(name: string | undefined, pageUrl: string): string[] {
  const words = new Set<string>();
  const first = name?.split(/[^A-Za-z0-9]+/).find((word) => word.length >= 3);
  if (first) words.add(first.toLowerCase());
  try {
    const host = new URL(pageUrl).hostname.replace(/^www\./, "").split(".");
    const domain = host.length >= 2 ? host[host.length - 2]! : host[0]!;
    if (domain.length >= 3) words.add(domain.toLowerCase());
  } catch {
    // No domain to add.
  }
  return [...words];
}

function siteHandles(html: string, pageUrl: string): Partial<Record<SocialPlatform, string>> {
  const handles: Partial<Record<SocialPlatform, string>> = {};
  for (const match of html.matchAll(/<a\b[^>]*\bhref\s*=\s*["']([^"']+)["']/gi)) {
    const url = resolve(decodeEntities(match[1]!), pageUrl);
    const found = url ? handleFromLink(url) : null;
    if (found && !handles[found.platform]) handles[found.platform] = found.handle;
  }
  return handles;
}

function tagsNamed(html: string, name: string): string[] {
  return [...html.matchAll(new RegExp(`<${name}\\b[^>]*>`, "gi"))].map((m) => m[0]);
}

function attr(tag: string, name: string): string | undefined {
  const match = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i").exec(tag);
  return match ? (match[1] ?? match[2] ?? match[3]) : undefined;
}

function resolve(href: string, base: string): string | null {
  try {
    const url = new URL(href, base);
    return url.protocol === "https:" || url.protocol === "http:" ? url.href : null;
  } catch {
    return null;
  }
}

function decodeEntities(text: string): string {
  return text
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&#x([0-9a-f]+);/gi, (_, code: string) => String.fromCodePoint(parseInt(code, 16)))
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCodePoint(Number(code)));
}
