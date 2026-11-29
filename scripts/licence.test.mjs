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
const isPaid = (file) =>
  /(^|\/)[^/]*\.paid(\.[^/]*)?(\/|$)/.test(file) || /(^|\/)paid\//.test(file);
const isTest = (file) => /\.test\.m?[jt]sx?$/.test(file) || /(^|\/)(test|e2e)\//.test(file);

// The only places core code may reach into paid code. Each one is a seam that keeps working
// (or hides the paid part) when the copy's edition has no paid features; docs/paid-code.md
// lists them. Tests and generated files are not counted.
const SEAMS = {
  "convex/clients.ts": ["./paid/portal"],
  "convex/mcp.ts": ["./lib/approvals.paid"],
  "convex/runs.ts": ["./lib/approvals.paid"],
  "packages/automation-core/src/index.ts": ["./approval.paid"],
  "packages/automation-core/src/logic.ts": ["./approval.paid"],
  "packages/automation-core/src/registry.ts": ["./approval.paid"],
  "packages/automation-core/src/workflows.ts": ["./approval.paid"],
  "src/components/automations/clips-run.tsx": ["./approval-status.paid"],
  "src/components/automations/node-panel.tsx": ["./approval-panel.paid"],
  "src/components/automations/run-steps.tsx": ["./approval-status.paid"],
  "src/components/automations/workflow-bar.tsx": ["./approval-panel.paid"],
  "src/components/review/review-room.tsx": ["./share-dialog.paid"],
  "src/components/clients/client-view.tsx": ["./portal-settings.paid"],
  "src/app/(auth)/accept-invitation/[invitationId]/page.tsx": [
    "@/components/auth/accept-invitation.paid",
  ],
  "src/components/settings/team-card.tsx": ["./team-invites.paid"],
  "src/app/share/[token]/page.tsx": ["@/components/review/shared-review.paid"],
  "src/app/portal/[token]/page.tsx": ["@/components/portal.paid/portal-view"],
  "src/app/portal/[token]/[projectId]/page.tsx": ["@/components/portal.paid/portal-view"],
};
const GENERATED = /^convex\/_generated\//;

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
  assert.match(
    text,
    /"\.paid\." in its file name or "\.paid" in a\s+folder name, and every source code file in a\s+folder named "paid"/,
  );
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

test("core code reaches paid code only through the listed seams", () => {
  const IMPORT = /(?:from\s+|import\(\s*|require\(\s*)["']([^"']+)["']/g;
  const found = {};
  for (const file of textFiles) {
    if (!/\.m?[jt]sx?$/.test(file) || isPaid(file) || isTest(file) || GENERATED.test(file))
      continue;
    for (const [, target] of read(file).matchAll(IMPORT)) {
      if (/\.paid(\.|\/|$)|(^|\/)paid(\/|$)/.test(target)) (found[file] ??= []).push(target);
    }
  }
  for (const list of Object.values(found)) list.sort();
  const seams = Object.fromEntries(Object.entries(SEAMS).map(([f, l]) => [f, [...l].sort()]));
  assert.deepEqual(found, seams);
});

test("the .paid. name check matches files and folders", () => {
  assert.ok(isPaid("convex/sharing.paid.ts"));
  assert.ok(isPaid("src/components/review.paid/panel.tsx"));
  assert.ok(!isPaid("src/components/paid-plans.tsx"));
  assert.ok(!isPaid("convex/repaid.ts"));
  assert.ok(isPaid("convex/paid/portal.ts"));
  assert.ok(!isPaid("convex/unpaid/portal.ts"));
});
