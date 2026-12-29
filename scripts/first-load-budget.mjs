// After `pnpm build`: fails when a page's first-load script grows past its budget.
// Reads each page's client reference manifest, which lists the script files the page
// needs before it shows (its layouts and the page itself), and adds up their sizes.
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

/** Script a page may load before it shows, in KB before compression. */
export const BUDGETS = { "(app)": 900 };

/** The script files a built page needs on first load. */
export function entryFiles(nextDir, route) {
  const file = path.join(nextDir, "server/app", route, "page_client-reference-manifest.js");
  const context = { globalThis: {} };
  context.globalThis = context;
  vm.runInNewContext(readFileSync(file, "utf8"), context);
  const manifest = Object.values(context.__RSC_MANIFEST ?? {})[0];
  return [...new Set(Object.values(manifest?.entryJSFiles ?? {}).flat())];
}

/** KB of script each budgeted page loads first, and whether it is over. */
export function checkBudgets(nextDir, budgets = BUDGETS) {
  return Object.entries(budgets).map(([route, limit]) => {
    let bytes = 0;
    for (const name of entryFiles(nextDir, route)) {
      const file = path.join(nextDir, name);
      if (existsSync(file)) bytes += readFileSync(file).length;
    }
    const kb = Math.round(bytes / 1024);
    return { route, kb, limit, over: kb > limit };
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const results = checkBudgets(path.resolve(".next"));
  for (const { route, kb, limit, over } of results) {
    console.log(`${over ? "OVER" : "ok"}  ${route}  ${kb} KB of ${limit} KB`);
  }
  if (results.some((result) => result.over)) {
    console.error("A page loads more script before it shows than its budget allows.");
    process.exit(1);
  }
}
