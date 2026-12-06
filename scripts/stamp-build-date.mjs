#!/usr/bin/env node
// Writes when this version was released into convex/lib/buildDate.ts, so a licence key
// whose updates ended before then leaves its paid features off in this version only.
// The date is the time of the commit the version is built from, taken from, in order:
// the first argument, TAKEWON_BUILD_DATE (Unix seconds or an ISO date), or git.
//
//   node scripts/stamp-build-date.mjs            # from git
//   node scripts/stamp-build-date.mjs 1767225600
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

export const FILE = fileURLToPath(new URL("../convex/lib/buildDate.ts", import.meta.url));

/** Unix seconds from seconds or an ISO date; null when it is neither. */
export function toSeconds(value) {
  const text = String(value ?? "").trim();
  if (!text) return null;
  if (/^\d+$/.test(text)) return Number(text);
  const ms = Date.parse(text);
  return Number.isNaN(ms) ? null : Math.floor(ms / 1000);
}

/** The commit time of HEAD, or null outside a git checkout. */
export function commitTime() {
  try {
    return toSeconds(execFileSync("git", ["log", "-1", "--format=%ct"], { encoding: "utf8" }));
  } catch {
    return null;
  }
}

/** The file's text with the date written in. */
export function stamp(source, seconds) {
  const line = /export const BUILD_DATE: number \| null = (?:null|\d+);/;
  if (!line.test(source)) throw new Error("BUILD_DATE line not found in convex/lib/buildDate.ts");
  return source.replace(line, `export const BUILD_DATE: number | null = ${seconds};`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const given = process.argv[2] ?? process.env.TAKEWON_BUILD_DATE;
  const seconds = given ? toSeconds(given) : commitTime();
  if (seconds === null) {
    console.error(
      given
        ? `Not a date: ${given}. Give Unix seconds or an ISO date.`
        : "No git history here. Pass the release date: TAKEWON_BUILD_DATE=<Unix seconds>.",
    );
    process.exit(1);
  }
  writeFileSync(FILE, stamp(readFileSync(FILE, "utf8"), seconds));
  console.log(`Build date ${new Date(seconds * 1000).toISOString()}`);
}
