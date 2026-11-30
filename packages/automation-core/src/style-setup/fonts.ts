/**
 * Font names as the style setup reads them: the family a CSS rule asks for first, with
 * quotes, fallbacks and the names frameworks give self-hosted fonts taken off.
 */

const GENERIC = new Set([
  "serif",
  "sans-serif",
  "monospace",
  "cursive",
  "fantasy",
  "system-ui",
  "ui-sans-serif",
  "ui-serif",
  "ui-monospace",
  "ui-rounded",
  "-apple-system",
  "blinkmacsystemfont",
  "segoe ui",
  "helvetica neue",
  "helvetica",
  "arial",
  "menlo",
  "consolas",
  "monaco",
  "courier new",
  "apple color emoji",
  "segoe ui emoji",
  "segoe ui symbol",
  "noto color emoji",
  "inherit",
  "initial",
  "unset",
  "emoji",
  "math",
  "normal",
  "bold",
  "italic",
  "none",
  "auto",
]);

/**
 * The name a font is known by, from one entry of a font stack. Next.js self-hosts fonts
 * under names such as `__Archivo_5e2a1b` and adds `Archivo Fallback`; both give `Archivo`.
 * Null for generic and system families, and for CSS variables.
 */
export function cleanFontName(raw: string): string | null {
  let name = raw
    .trim()
    .replace(/^["']|["']$/g, "")
    .trim();
  if (!name || name.startsWith("var(") || name.startsWith("--")) return null;
  const framework = /^__(.+?)_(?:Fallback_)?[0-9a-f]{4,}$/i.exec(name);
  if (framework) name = framework[1]!.replace(/_/g, " ");
  name = name.replace(/\s+Fallback$/i, "").trim();
  if (!name || GENERIC.has(name.toLowerCase())) return null;
  // Code and icon fonts are never the brand's heading or body type.
  if (/mono|code|emoji|icon|symbol|awesome/i.test(name)) return null;
  if (!/^[A-Za-z][A-Za-z0-9 ._-]{0,79}$/.test(name)) return null;
  return name;
}

/** The first real font in a `font-family` value, or null when it only names system fonts. */
export function firstFont(stack: string): string | null {
  for (const part of splitStack(stack)) {
    const name = cleanFontName(part);
    if (name) return name;
  }
  return null;
}

function splitStack(stack: string): string[] {
  const parts: string[] = [];
  let current = "";
  let quote: string | null = null;
  for (const char of stack) {
    if (quote) {
      if (char === quote) quote = null;
      current += char;
    } else if (char === '"' || char === "'") {
      quote = char;
      current += char;
    } else if (char === ",") {
      parts.push(current);
      current = "";
    } else current += char;
  }
  parts.push(current);
  return parts;
}

/** The families a Google Fonts stylesheet link loads, such as `Inter` and `Playfair Display`. */
export function googleFontsIn(href: string): string[] {
  let url: URL;
  try {
    url = new URL(href, "https://fonts.googleapis.com");
  } catch {
    return [];
  }
  if (url.hostname !== "fonts.googleapis.com") return [];
  const families = url.searchParams
    .getAll("family")
    .flatMap((value) => value.split("|"))
    .map((value) => value.split(":")[0]!.replace(/\+/g, " ").trim())
    .map(cleanFontName)
    .filter((name): name is string => name !== null);
  return [...new Set(families)];
}
