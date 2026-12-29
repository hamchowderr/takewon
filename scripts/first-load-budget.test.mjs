// Run with `node --test` (part of `pnpm test`).
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { checkBudgets, entryFiles } from "./first-load-budget.mjs";

/** A built `.next` folder with one page needing the given script files. */
function built(files) {
  const dir = mkdtempSync(path.join(tmpdir(), "budget-"));
  const page = path.join(dir, "server/app/(app)");
  mkdirSync(page, { recursive: true });
  mkdirSync(path.join(dir, "static/chunks"), { recursive: true });
  const manifest = {
    "/(app)/page": { entryJSFiles: { "[project]/src/app/(app)/layout": Object.keys(files) } },
  };
  writeFileSync(
    path.join(page, "page_client-reference-manifest.js"),
    `globalThis.__RSC_MANIFEST = globalThis.__RSC_MANIFEST || {};\nglobalThis.__RSC_MANIFEST["/(app)/page"] = ${JSON.stringify(manifest["/(app)/page"])};`,
  );
  for (const [name, kb] of Object.entries(files)) {
    writeFileSync(path.join(dir, name), Buffer.alloc(kb * 1024));
  }
  return dir;
}

test("lists the script files a page needs first", () => {
  const dir = built({ "static/chunks/a.js": 1, "static/chunks/b.js": 2 });
  assert.deepEqual(entryFiles(dir, "(app)"), ["static/chunks/a.js", "static/chunks/b.js"]);
});

test("passes a page within its budget", () => {
  const dir = built({ "static/chunks/a.js": 300, "static/chunks/b.js": 200 });
  assert.deepEqual(checkBudgets(dir, { "(app)": 900 }), [
    { route: "(app)", kb: 500, limit: 900, over: false },
  ]);
});

test("fails a page over its budget", () => {
  const dir = built({ "static/chunks/a.js": 700, "static/chunks/b.js": 300 });
  assert.equal(checkBudgets(dir, { "(app)": 900 })[0].over, true);
});
