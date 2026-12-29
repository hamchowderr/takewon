#!/usr/bin/env node
// Writes the licence service's refund list into convex/lib/releaseRefundList.ts, so a key
// refunded before this release runs as Community in it, even offline. The list comes from
// TAKEWON_LICENSE_SERVICE_URL (default https://license.takewon.com), GET /licence/revocations.
// When it can't be read the release goes on without one and this prints a warning: the
// daily check still finds refunds on copies that go online.
//
//   node scripts/stamp-refund-list.mjs
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

export const FILE = fileURLToPath(new URL("../convex/lib/releaseRefundList.ts", import.meta.url));
export const DEFAULT_SERVICE = "https://license.takewon.com";

const LIST = /^TKWR1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;

/** Whether text is shaped like a signed refund list (the app checks the signature). */
export function looksLikeList(text) {
  return LIST.test(String(text ?? "").trim());
}

/** The file's text with the list written in. */
export function stamp(source, list) {
  const line = /export const RELEASE_REFUND_LIST: string \| null = (?:null|"[^"\n]*");/;
  if (!line.test(source)) {
    throw new Error("RELEASE_REFUND_LIST line not found in convex/lib/releaseRefundList.ts");
  }
  if (!looksLikeList(list)) throw new Error("Not a refund list.");
  return source.replace(
    line,
    `export const RELEASE_REFUND_LIST: string | null = ${JSON.stringify(list.trim())};`,
  );
}

/** Reads the list from the licence service; null when it can't. */
export async function fetchList(service = process.env.TAKEWON_LICENSE_SERVICE_URL) {
  const base = (service?.trim() || DEFAULT_SERVICE).replace(/\/+$/, "");
  try {
    const answer = await fetch(`${base}/licence/revocations`, {
      signal: AbortSignal.timeout(15_000),
    });
    if (!answer.ok) return null;
    const text = (await answer.text()).trim();
    return looksLikeList(text) ? text : null;
  } catch {
    return null;
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const list = await fetchList();
  if (list) {
    writeFileSync(FILE, stamp(readFileSync(FILE, "utf8"), list));
    console.log("Refund list written into this release.");
  } else {
    console.warn("Warning: couldn't read the licence refund list; this release carries none.");
  }
}
