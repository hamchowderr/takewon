/**
 * Reading what someone pastes into Site Sign-Ins, and splitting it by site.
 *
 * Browser extensions export cookies as a cookies.txt file (Netscape format: seven fields
 * split by tabs) or as JSON. A paste can also lose its tabs on the way, which leaves
 * spaces. All of these are read and written back out as a clean cookies.txt per site, the
 * format the toolkit's downloader takes. Anything else is turned away with the line it
 * stopped at, so a bad paste never gets stored. Used by the server and, to check a paste
 * as it is typed, by the Site Sign-Ins window.
 */

export type Cookie = {
  host: string;
  subdomains: boolean;
  path: string;
  secure: boolean;
  /** Seconds since 1970; 0 for a cookie that lasts until the browser closes. */
  expires: number;
  name: string;
  value: string;
  httpOnly: boolean;
};

export type ReadCookies =
  | {
      ok: true;
      /** A clean cookies.txt for each site, by site ("youtube.com"), sites in order. */
      bySite: Record<string, string>;
      /** Sites in the paste whose every cookie has already run out; not kept. */
      runOut: string[];
    }
  | { ok: false; problem: string };

const HEADER = "# Netscape HTTP Cookie File";

// Endings under which a site's name takes three parts: "bbc.co.uk", not "co.uk".
const TWO_PART_ENDINGS = new Set([
  "co.uk",
  "org.uk",
  "ac.uk",
  "gov.uk",
  "com.au",
  "net.au",
  "org.au",
  "co.nz",
  "co.jp",
  "co.kr",
  "com.br",
  "com.mx",
  "co.in",
  "co.za",
  "com.tr",
  "com.sg",
]);

// Short links and old names whose videos need the cookies of the site they lead to.
const SAME_SITE: Record<string, string> = {
  "youtu.be": "youtube.com",
  "youtube-nocookie.com": "youtube.com",
  "twitter.com": "x.com",
  "fb.watch": "facebook.com",
  "instagr.am": "instagram.com",
  "redd.it": "reddit.com",
};

/** The site a host belongs to: "www.youtube.com" and "m.youtube.com" are "youtube.com". */
export function siteOfHost(host: string): string {
  const parts = host.replace(/^\./, "").toLowerCase().split(".");
  const two = parts.slice(-2).join(".");
  const site = TWO_PART_ENDINGS.has(two) ? parts.slice(-3).join(".") : two;
  return SAME_SITE[site] ?? site;
}

/** The site whose cookies a link needs, or null when it is not a link. */
export function siteForLink(url: string): string | null {
  try {
    return siteOfHost(new URL(url).hostname);
  } catch {
    return null;
  }
}

const HOST = /^\.?[a-z0-9-]+(\.[a-z0-9-]+)+$/i;
const YES_NO = /^(TRUE|FALSE)$/i;

function line(problem: string, number: number) {
  return { ok: false as const, problem: `Line ${number} is not a cookie: ${problem}` };
}

/** One cookies.txt line as its seven fields, mending tabs that turned into spaces. */
function fieldsOf(text: string): string[] {
  const tabbed = text.split("\t");
  if (tabbed.length >= 7) return [...tabbed.slice(0, 6), tabbed.slice(6).join("\t")];
  const spaced = text.trim().split(/\s+/);
  if (spaced.length >= 7) return [...spaced.slice(0, 6), spaced.slice(6).join(" ")];
  return tabbed;
}

function readNetscape(text: string): Cookie[] | { ok: false; problem: string } {
  const cookies: Cookie[] = [];
  const lines = text.split(/\r?\n/);
  for (let index = 0; index < lines.length; index++) {
    const number = index + 1;
    let raw = lines[index].trim();
    let httpOnly = false;
    if (raw.startsWith("#HttpOnly_")) {
      raw = raw.slice("#HttpOnly_".length);
      httpOnly = true;
    }
    if (!raw || raw.startsWith("#")) continue;
    const fields = fieldsOf(raw);
    if (fields.length < 7) {
      return line(
        "it needs seven parts (site, TRUE or FALSE, path, TRUE or FALSE, when it runs out, name, value).",
        number,
      );
    }
    const [host, subdomains, path, secure, expires, name, value] = fields;
    if (!HOST.test(host)) return line(`"${host.slice(0, 40)}" is not a site.`, number);
    if (!YES_NO.test(subdomains) || !YES_NO.test(secure)) {
      return line("its second and fourth parts must be TRUE or FALSE.", number);
    }
    if (!path.startsWith("/")) return line("its third part must be a path such as /.", number);
    if (!/^\d+(\.\d+)?$/.test(expires)) {
      return line("its fifth part must be when it runs out, as a number.", number);
    }
    if (!name) return line("it has no name.", number);
    cookies.push({
      host: host.toLowerCase(),
      subdomains: /^TRUE$/i.test(subdomains),
      path,
      secure: /^TRUE$/i.test(secure),
      expires: Math.floor(Number(expires)),
      name,
      value,
      httpOnly,
    });
  }
  return cookies;
}

type JsonCookie = {
  domain?: unknown;
  hostOnly?: unknown;
  path?: unknown;
  secure?: unknown;
  expirationDate?: unknown;
  expires?: unknown;
  session?: unknown;
  name?: unknown;
  value?: unknown;
  httpOnly?: unknown;
};

function readJson(text: string): Cookie[] | { ok: false; problem: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return {
      ok: false,
      problem: "That looks like JSON, but it is cut off or broken. Copy it again in full.",
    };
  }
  const list = Array.isArray(parsed) ? parsed : [parsed];
  const cookies: Cookie[] = [];
  for (const [index, item] of list.entries()) {
    const one = (item ?? {}) as JsonCookie;
    const host = typeof one.domain === "string" ? one.domain : "";
    if (!HOST.test(host) || typeof one.name !== "string" || !one.name) {
      return {
        ok: false,
        problem: `Cookie ${index + 1} in the JSON has no site or no name.`,
      };
    }
    const when = typeof one.expirationDate === "number" ? one.expirationDate : one.expires;
    cookies.push({
      host: host.toLowerCase(),
      subdomains: one.hostOnly === true ? false : host.startsWith("."),
      path: typeof one.path === "string" && one.path.startsWith("/") ? one.path : "/",
      secure: one.secure === true,
      expires: one.session === true || typeof when !== "number" ? 0 : Math.floor(when),
      name: one.name,
      value: typeof one.value === "string" ? one.value : String(one.value ?? ""),
      httpOnly: one.httpOnly === true,
    });
  }
  return cookies;
}

function written(cookie: Cookie): string {
  // A cookie for every subdomain is written with its leading dot, the way curl reads it.
  const host = cookie.subdomains && !cookie.host.startsWith(".") ? `.${cookie.host}` : cookie.host;
  const fields = [
    `${cookie.httpOnly ? "#HttpOnly_" : ""}${host}`,
    cookie.subdomains ? "TRUE" : "FALSE",
    cookie.path,
    cookie.secure ? "TRUE" : "FALSE",
    String(cookie.expires),
    cookie.name,
    cookie.value,
  ];
  return fields.join("\t");
}

/** Reads a paste, checks it, and gives back a clean cookies.txt per site. */
export function readCookies(text: string, now = Date.now()): ReadCookies {
  const trimmed = text.trim();
  if (!trimmed) return { ok: false, problem: "Paste the cookies first." };
  if (!trimmed.includes("\n") && /^[^\s=;]+=[^;]*(;\s*[^\s=;]+=[^;]*)+;?$/.test(trimmed)) {
    return {
      ok: false,
      problem:
        "That is a header string, which does not say which site each cookie is for. In the extension, set Export Format to Netscape, then copy again.",
    };
  }
  const read = /^[[{]/.test(trimmed) ? readJson(trimmed) : readNetscape(trimmed);
  if (!Array.isArray(read)) return read;
  if (read.length === 0) {
    return {
      ok: false,
      problem: "There are no cookies in it. Export them again while you are signed in to the site.",
    };
  }
  const bySite = new Map<string, Cookie[]>();
  for (const cookie of read) {
    const site = siteOfHost(cookie.host);
    bySite.set(site, [...(bySite.get(site) ?? []), cookie]);
  }
  const kept: Record<string, string> = {};
  const runOut: string[] = [];
  for (const site of [...bySite.keys()].sort()) {
    const live = bySite
      .get(site)!
      .filter((cookie) => cookie.expires === 0 || cookie.expires * 1000 > now);
    if (live.length === 0) runOut.push(site);
    else kept[site] = `${HEADER}\n${live.map(written).join("\n")}\n`;
  }
  if (Object.keys(kept).length === 0) {
    return {
      ok: false,
      problem:
        "Every cookie in it has already run out. Sign in to the site again, then export new ones.",
    };
  }
  return { ok: true, bySite: kept, runOut };
}
