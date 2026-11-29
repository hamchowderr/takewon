// Keeps the GitHub workflows safe to run. Run with `node --test` (part of `pnpm test`).
//
// - Every workflow starts from read-only permissions; a job that publishes asks for more itself.
// - Every action is pinned to a commit, so a moved tag can't change what runs with our secrets.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const dir = join(dirname(fileURLToPath(import.meta.url)), "..", ".github", "workflows");
const workflows = readdirSync(dir).filter((file) => /\.ya?ml$/.test(file));

test("there are workflows to check", () => assert.ok(workflows.length > 0));

for (const file of workflows) {
  const text = readFileSync(join(dir, file), "utf8");

  test(`${file} starts from read-only permissions`, () => {
    assert.match(text, /^permissions:\n {2}contents: read$/m);
  });

  test(`${file} pins every action to a commit`, () => {
    const uses = [...text.matchAll(/uses:\s*(\S+)/g)].map((match) => match[1]);
    for (const ref of uses) assert.match(ref, /@[0-9a-f]{40}$/, `${ref} is not pinned`);
  });

  test(`${file} names the Rust toolchain wherever it is pinned`, () => {
    const steps = text.split(/\n\s*- /).filter((step) => step.includes("dtolnay/rust-toolchain@"));
    for (const step of steps) assert.match(step, /toolchain: stable/);
  });
}

// The account runs 20 jobs at once across every repository. A pull request run that a newer
// push or edit has made moot must make room, or the queue backs up for hours.
for (const file of workflows) {
  const text = readFileSync(join(dir, file), "utf8");
  if (!/^ {2}pull_request:/m.test(text)) continue;

  test(`${file} cancels a pull request's older run`, () => {
    const block = text.match(/^concurrency:\n((?: {2}.*\n)+)/m);
    assert.ok(block, "no concurrency group");
    assert.match(block[1], /group: .*\$\{\{ github\.(ref|event\.pull_request\.number) \}\}/);
    assert.match(block[1], /cancel-in-progress: (true|\$\{\{ github\.event_name == 'pull_request' \}\})/);
  });
}

// A workflow that runs again when a PR is retitled or its description changes leaves the
// old run's result on the same commit. It must delete those older runs, or the PR stays red.
for (const file of workflows) {
  const text = readFileSync(join(dir, file), "utf8");
  if (!/types: \[[^\]]*\bedited\b/.test(text)) continue;

  test(`${file} clears its older results on the same commit`, () => {
    const job = text.match(/^ {2}clear-old-results:\n((?: {4}.*\n|\n)+)/m);
    assert.ok(job, "no clear-old-results job");
    assert.match(job[1], /actions: write/);
    assert.match(job[1], new RegExp(`actions/workflows/${file.replace(".", "\\.")}/runs\\?head_sha=`));
    assert.match(job[1], /select\(\.id < \$RUN_ID/);
    assert.match(job[1], /-X DELETE "repos\/\$REPO\/actions\/runs\/\$id"/);
  });
}
