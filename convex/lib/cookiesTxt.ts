/**
 * Reading what someone pastes into Site Sign-Ins, and splitting it by site.
 *
 * Browser extensions export cookies as a cookies.txt file (Netscape format: seven fields
 * split by tabs) or as JSON. A paste can also lose its tabs on the way, which leaves
 * spaces, or arrive as one header line. All of these are read, mended where needed, and
 * written back out as a clean cookies.txt per site, the format the toolkit's downloader
 * takes, so people never have to fix a paste by hand. Used by the server and, to check a
 * paste as it is typed, by the Site Sign-Ins window.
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
      /** Lines that were not cookies at all, left out. */
      skipped: number;
    }
  | { ok: false; problem: string; needsSite?: true };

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

// How people name the sites videos are most often brought in from.
const SITE_NAMES: Record<string, string> = {
  "youtube.com": "YouTube",
  "tiktok.com": "TikTok",
  "instagram.com": "Instagram",
  "facebook.com": "Facebook",
  "x.com": "X",
  "linkedin.com": "LinkedIn",
  "vimeo.com": "Vimeo",
  "reddit.com": "Reddit",
  "dailymotion.com": "Dailymotion",
  "twitch.tv": "Twitch",
  "loom.com": "Loom",
  "threads.net": "Threads",
  "threads.com": "Threads",
  "pinterest.com": "Pinterest",
  "snapchat.com": "Snapchat",
  "rumble.com": "Rumble",
  "kick.com": "Kick",
};

/** A site as people say it: "youtube.com" is "YouTube"; one not listed keeps its name. */
export function siteName(site: string): string {
  return SITE_NAMES[site] ?? site;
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

/** What to tell someone whose paste held nothing we could use. */
export const NOTHING_USABLE =
  "There are no cookies in that. Open the site you are signed in to, click the Get cookies.txt LOCALLY extension, press Copy, then paste here.";
const ALL_RUN_OUT =
  "These cookies have run out. Sign in to the site again in your browser, then copy its cookies again.";

/** One cookies.txt line as its seven fields, mending tabs that turned into spaces. */
function fieldsOf(text: string): string[] {
  const tabbed = text.split("\t");
  if (tabbed.length >= 7) return [...tabbed.slice(0, 6), tabbed.slice(6).join("\t")];
  const spaced = text.trim().split(/\s+/);
  if (spaced.length >= 7) return [...spaced.slice(0, 6), spaced.slice(6).join(" ")];
  return tabbed;
}

/**
 * A cookies.txt line, mended where it can be: a site with no dot rule, a missing path or a
 * date that is not a number are filled in the way browsers would. Null for a line that is
 * not a cookie at all (it is left out; the rest still count).
 */
function cookieOfLine(text: string): Cookie | null {
  let raw = text.trim();
  let httpOnly = false;
  if (raw.startsWith("#HttpOnly_")) {
    raw = raw.slice("#HttpOnly_".length);
    httpOnly = true;
  }
  if (!raw || raw.startsWith("#")) return null;
  const fields = fieldsOf(raw);
  if (fields.length < 7) return null;
  const [host, subdomains, path, secure, expires, name, value] = fields;
  if (!HOST.test(host) || !name) return null;
  return {
    host: host.toLowerCase(),
    subdomains: YES_NO.test(subdomains) ? /^TRUE$/i.test(subdomains) : host.startsWith("."),
    path: path.startsWith("/") ? path : "/",
    secure: YES_NO.test(secure) ? /^TRUE$/i.test(secure) : true,
    expires: /^\d+(\.\d+)?$/.test(expires) ? Math.floor(Number(expires)) : 0,
    name,
    value,
    httpOnly,
  };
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

function cookieOfJson(item: unknown): Cookie | null {
  const one = (item ?? {}) as JsonCookie;
  const host = typeof one.domain === "string" ? one.domain.trim() : "";
  if (!HOST.test(host) || typeof one.name !== "string" || !one.name) return null;
  const when = typeof one.expirationDate === "number" ? one.expirationDate : one.expires;
  return {
    host: host.toLowerCase(),
    subdomains: one.hostOnly === true ? false : host.startsWith("."),
    path: typeof one.path === "string" && one.path.startsWith("/") ? one.path : "/",
    secure: one.secure !== false,
    expires: one.session === true || typeof when !== "number" ? 0 : Math.floor(when),
    name: one.name,
    value: typeof one.value === "string" ? one.value : String(one.value ?? ""),
    httpOnly: one.httpOnly === true,
  };
}

/** JSON as exporters write it: a list of cookies, or an object holding one. */
function jsonCookies(text: string): Cookie[] | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }
  const list = Array.isArray(parsed)
    ? parsed
    : Array.isArray((parsed as { cookies?: unknown })?.cookies)
      ? (parsed as { cookies: unknown[] }).cookies
      : [parsed];
  return list.map(cookieOfJson).filter((cookie): cookie is Cookie => cookie !== null);
}

/**
 * Cookies copied as one header line ("SID=abc; HSID=def", maybe after "Cookie:"), which
 * do not say which site they are for. Null when the text is not that.
 */
function headerPairs(text: string): [string, string][] | null {
  const line = text.replace(/^cookie:\s*/i, "").trim();
  if (line.includes("\n") || line.includes("\t")) return null;
  const pairs = line
    .split(";")
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => {
      const at = part.indexOf("=");
      return at > 0
        ? ([part.slice(0, at).trim(), part.slice(at + 1).trim()] as [string, string])
        : null;
    });
  if (pairs.length === 0 || pairs.some((pair) => pair === null || /\s/.test(pair[0]))) return null;
  return pairs as [string, string][];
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

/** A site name as someone types it ("https://www.YouTube.com/") made into "youtube.com". */
export function typedSite(typed: string): string | null {
  const host = typed
    .trim()
    .toLowerCase()
    .replace(/^[a-z]+:\/\//, "")
    .split(/[/?#]/)[0];
  return HOST.test(host) ? siteOfHost(host) : null;
}

/**
 * Reads a paste and gives back a clean cookies.txt per site. Whatever can be read is kept
 * and mended; lines that are not cookies are left out (`skipped`). Cookies copied as a
 * header line need to be told their site (`site`); without it the answer asks for one.
 */
export function readCookies(
  text: string,
  { now = Date.now(), site }: { now?: number; site?: string } = {},
): ReadCookies {
  const trimmed = text.trim().replace(/^﻿/, "");
  if (!trimmed) return { ok: false, problem: "Paste the cookies first." };

  let cookies: Cookie[];
  let skipped = 0;
  const pairs = headerPairs(trimmed);
  if (pairs) {
    const host = site ? typedSite(site) : null;
    if (!host) {
      return {
        ok: false,
        needsSite: true,
        problem: "These cookies don't say which site they are for. Type the site below.",
      };
    }
    cookies = pairs.map(([name, value]) => ({
      host: `.${host}`,
      subdomains: true,
      path: "/",
      secure: true,
      expires: 0,
      name,
      value,
      httpOnly: false,
    }));
  } else if (/^[[{]/.test(trimmed) && jsonCookies(trimmed) !== null) {
    cookies = jsonCookies(trimmed)!;
  } else {
    cookies = [];
    for (const raw of trimmed.split(/\r?\n/)) {
      const cookie = cookieOfLine(raw);
      if (cookie) cookies.push(cookie);
      else if (raw.trim() && !raw.trim().startsWith("#")) skipped++;
    }
  }
  if (cookies.length === 0) return { ok: false, problem: NOTHING_USABLE };

  const bySite = new Map<string, Cookie[]>();
  for (const cookie of cookies) {
    const one = siteOfHost(cookie.host);
    bySite.set(one, [...(bySite.get(one) ?? []), cookie]);
  }
  const kept: Record<string, string> = {};
  const runOut: string[] = [];
  for (const one of [...bySite.keys()].sort()) {
    const live = bySite
      .get(one)!
      .filter((cookie) => cookie.expires === 0 || cookie.expires * 1000 > now);
    if (live.length === 0) runOut.push(one);
    else kept[one] = `${HEADER}\n${live.map(written).join("\n")}\n`;
  }
  if (Object.keys(kept).length === 0) return { ok: false, problem: ALL_RUN_OUT };
  return { ok: true, bySite: kept, runOut, skipped };
}
