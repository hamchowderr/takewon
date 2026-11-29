// The Live backend workflow pushes main's Convex functions to the live app after a merge.
// Run with `node --test` (part of `pnpm test`).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const workflow = readFileSync(
  new URL("../.github/workflows/convex-live.yml", import.meta.url),
  "utf8",
);

test("runs when a merge reaches main, and by hand", () => {
  assert.match(workflow, /push:\n {4}branches: \[main\]/);
  assert.match(workflow, /workflow_dispatch:/);
});

test("never runs on pull requests, so a fork never sees the key", () => {
  assert.doesNotMatch(workflow, /pull_request/);
});

test("deploys to the live Convex with the live key", () => {
  assert.match(workflow, /secrets\.TAKEWON_CONVEX_ADMIN_KEY/);
  assert.match(workflow, /https:\/\/api\.takewon\.com/);
  assert.match(workflow, /convex deploy -y/);
});

test("one deploy at a time, never cut short by the next", () => {
  assert.match(workflow, /group: convex-live\n {2}cancel-in-progress: false/);
});
