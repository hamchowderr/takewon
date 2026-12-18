#!/usr/bin/env node
// Before a new version's backend is pushed: says when the copy's licence key doesn't
// cover it, so the paid features turning off after an update is never a surprise. It
// only warns; the push goes ahead and every bit of data stays.
//
// Reads this version's release date from convex/lib/buildDate.ts and the key in use from
// the running backend (`convex run licence/licence:planForGates`, with the CONVEX_SELF_HOSTED_*
// settings). Says nothing when either is unknown.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const FILE = fileURLToPath(new URL("../convex/lib/buildDate.ts", import.meta.url));

/** This version's release date, Unix seconds, or null in an unstamped clone. */
export function buildDateIn(source) {
  const match = /BUILD_DATE: number \| null = (\d+);/.exec(source);
  return match ? Number(match[1]) : null;
}

const day = (seconds) =>
  new Date(seconds * 1000).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });

/** The warning for this version and the copy's plan, or null when the key covers it. */
export function coverageWarning(buildDate, plan) {
  if (buildDate === null || !plan || plan.updatesUntil == null) return null;
  if (buildDate <= plan.updatesUntil || plan.features.length === 0) return null;
  return [
    `This version came out on ${day(buildDate)}, after your licence key's updates ended on ${day(plan.updatesUntil)}.`,
    "Once it is up, its paid features are off. Your data stays as it is.",
    `To keep them, install a version from on or before ${day(plan.updatesUntil)} (images tagged sha-<commit>, https://github.com/hamchowderr/takewon/commits/main/?until=${new Date(plan.updatesUntil * 1000).toISOString().slice(0, 10)}), or renew updates at https://takewon.com/pricing.`,
  ].join("\n");
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const buildDate = buildDateIn(readFileSync(FILE, "utf8"));
  let plan = null;
  if (buildDate !== null) {
    try {
      const convex = process.env.CONVEX_BIN ?? "npx";
      const args = process.env.CONVEX_BIN ? [] : ["convex"];
      plan = JSON.parse(
        execFileSync(convex, [...args, "run", "licence/licence:planForGates"], {
          encoding: "utf8",
          stdio: ["ignore", "pipe", "ignore"],
        }),
      );
    } catch {
      // A first push, or a backend from before licence keys: nothing to compare with.
    }
  }
  const warning = coverageWarning(buildDate, plan);
  if (warning) console.warn(`\n${warning}\n`);
}
