import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { AGREEMENT, checkPullRequest } from "./contributor-agreement.mjs";

const root = new URL("..", import.meta.url).pathname;

test("an outside pull request without the line fails", () => {
  assert.equal(checkPullRequest({ author: "someone", body: "Fixes a typo" }).ok, false);
  assert.equal(checkPullRequest({ author: "someone", body: null }).ok, false);
});

test("an outside pull request with the line passes", () => {
  assert.equal(checkPullRequest({ author: "someone", body: `Fix\n\n${AGREEMENT}` }).ok, true);
});

test("the owner and dependency bots don't need it", () => {
  assert.equal(checkPullRequest({ author: "hamchowderr", body: "" }).ok, true);
  assert.equal(checkPullRequest({ author: "dependabot[bot]", body: "" }).ok, true);
});

test("the agreement, the template and CONTRIBUTING use the same line", () => {
  assert.ok(readFileSync(`${root}CONTRIBUTOR_LICENSE_AGREEMENT.md`, "utf8").includes(AGREEMENT));
  assert.ok(readFileSync(`${root}.github/pull_request_template.md`, "utf8").includes(AGREEMENT));
  assert.match(readFileSync(`${root}CONTRIBUTING.md`, "utf8"), /CONTRIBUTOR_LICENSE_AGREEMENT\.md/);
});

test("the workflow runs the check with the pull request's author and body", () => {
  const workflow = readFileSync(`${root}.github/workflows/contributor-agreement.yml`, "utf8");
  assert.match(workflow, /node scripts\/contributor-agreement\.mjs/);
  assert.match(workflow, /PR_AUTHOR: \$\{\{ github\.event\.pull_request\.user\.login \}\}/);
  assert.match(workflow, /PR_BODY: \$\{\{ github\.event\.pull_request\.body \}\}/);
});
