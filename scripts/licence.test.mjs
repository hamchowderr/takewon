// Takewon's core is under the Sustainable Use License; files with ".paid." in the name
// or ".paid" in a folder name are under the Takewon License (LICENSE_PAID.md). Keeps the
// licence files, every package's licence field, the docs and the code in step, and
// fails on any AGPL or "open source" claim left over from before the switch.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const root = new URL("..", import.meta.url).pathname;
const read = (path) => readFileSync(join(root, path), "utf8");
const tracked = execFileSync("git", ["ls-files", "-co", "--exclude-standard"], {
  cwd: root,
  encoding: "utf8",
})
  .split("\n")
  .filter(Boolean)
  .filter((file) => !file.startsWith(".beads/"));
const TEXT =
  /\.(m?[jt]sx?|json|md|mdx|ya?ml|toml|css|html|txt|sh|rs)$|(^|\/)(LICENSE|NOTICE|Dockerfile)$/;
const textFiles = tracked.filter((file) => TEXT.test(file) && file !== "pnpm-lock.yaml");
const isPaid = (file) => /(^|\/)[^/]*\.paid(\.[^/]*)?(\/|$)/.test(file);

// Files allowed to name the AGPL: they say earlier releases were under it.
const HISTORY = new Set(["NOTICE", "docs/licensing.md", "scripts/licence.test.mjs"]);

test("LICENSE is the Sustainable Use License, with Otaku Solutions as licensor", () => {
  const text = read("LICENSE");
  assert.match(text, /## Sustainable Use License\s+Version 1\.0/);
  assert.match(
    text,
    /only for your own internal business purposes or for non-commercial or\s+personal use/,
  );
  assert.match(text, /The licensor is Otaku Solutions\./);
  assert.match(text, /"\.paid\."[\s\S]*LICENSE_PAID\.md/);
});

test("LICENSE_PAID.md is the Takewon License and covers the .paid. files", () => {
  const text = read("LICENSE_PAID.md");
  assert.match(text, /^# The Takewon License/);
  assert.match(text, /"\.paid\." in its file name or "\.paid" in a\s+folder name/);
  assert.match(text, /Otaku Solutions/);
});

test("every package.json points at LICENSE", () => {
  const files = [
    "package.json",
    "apps/desktop/package.json",
    ...readdirSync(join(root, "packages")).map((name) => `packages/${name}/package.json`),
  ];
  for (const file of files) {
    assert.equal(JSON.parse(read(file)).license, "SEE LICENSE IN LICENSE", file);
  }
});

test("the desktop app names the same licence", () => {
  assert.match(
    read("apps/desktop/src-tauri/Cargo.toml"),
    /^license-file = "\.\.\/\.\.\/\.\.\/LICENSE"$/m,
  );
  const bundle = JSON.parse(read("apps/desktop/src-tauri/tauri.conf.json")).bundle;
  assert.equal(bundle.license, "LicenseRef-Sustainable-Use-1.0");
  assert.match(bundle.copyright, /Sustainable Use License/);
});

test("README names both licences, the NOTICE and the licensing page", () => {
  const licence = read("README.md").split("## Licence")[1] ?? "";
  assert.match(licence, /Sustainable Use License/);
  assert.match(licence, /\[LICENSE_PAID\.md\]\(LICENSE_PAID\.md\)/);
  assert.match(licence, /\[NOTICE\]\(NOTICE\)/);
  assert.match(licence, /\[docs\/licensing\.md\]\(docs\/licensing\.md\)/);
  assert.match(read("NOTICE"), /Sustainable Use License/);
});

test("nothing in Takewon's own files still names the AGPL", () => {
  const offenders = textFiles
    .filter((file) => !HISTORY.has(file))
    .filter((file) => /\bAGPL|Affero/i.test(read(file)));
  assert.deepEqual(offenders, []);
});

test("nothing calls Takewon itself open source", () => {
  // "Open source" is fine for the toolkit, shadcn/ui and other people's code.
  const OTHERS = /toolkit|engine|shadcn|plugins|nca|ffmpeg|whisper|mastra|n8n/i;
  const offenders = [];
  for (const file of textFiles.filter((name) => name !== "scripts/licence.test.mjs")) {
    read(file)
      .split("\n")
      .forEach((line, index) => {
        if (/open[ -]source/i.test(line) && !/not open[ -]source/i.test(line) && !OTHERS.test(line))
          offenders.push(`${file}:${index + 1}`);
      });
  }
  assert.deepEqual(offenders, []);
});

test("no .paid. file carries a licence of its own", () => {
  for (const file of textFiles.filter(isPaid)) {
    assert.doesNotMatch(read(file), /SPDX-License-Identifier/, file);
  }
});

test("the GPL-2.0 toolkit schemas stay test data", () => {
  const readers = textFiles
    .filter((file) => /\.m?[jt]sx?$/.test(file) && !file.includes("/test/") && !HISTORY.has(file))
    .filter((file) => read(file).includes("toolkit-schemas.json"));
  assert.deepEqual(readers, []);
});

test("paid code never imports the toolkit-derived recipes", () => {
  const importers = textFiles
    .filter(isPaid)
    .filter((file) => /from\s+["'][^"']*\/recipes["']/.test(read(file)));
  assert.deepEqual(importers, []);
});

test("the .paid. name check matches files and folders", () => {
  assert.ok(isPaid("convex/sharing.paid.ts"));
  assert.ok(isPaid("src/components/review.paid/panel.tsx"));
  assert.ok(!isPaid("src/components/paid-plans.tsx"));
  assert.ok(!isPaid("convex/repaid.ts"));
});
