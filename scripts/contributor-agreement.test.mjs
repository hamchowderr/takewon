import { test } from "node:test";
import assert from "node:assert/strict";
import { AGREEMENT, checkPullRequest } from "./contributor-agreement.mjs";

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
