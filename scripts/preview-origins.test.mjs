// Run with `node --test` (part of `pnpm test`).
import { test } from "node:test";
import assert from "node:assert/strict";
import { withOrigins } from "./preview-origins.mjs";

const PREVIEWS = "https://takewon-*-otaku-solutions.vercel.app";

test("adds the previews' pattern after what is there", () => {
  assert.equal(
    withOrigins("https://a.example", [PREVIEWS]),
    `https://a.example,${PREVIEWS}`,
  );
});

test("sets it when nothing is there", () => {
  assert.equal(withOrigins("", [PREVIEWS]), PREVIEWS);
  assert.equal(withOrigins(undefined, [PREVIEWS]), PREVIEWS);
});

test("changes nothing when it is already there", () => {
  assert.equal(withOrigins(` https://a.example , ${PREVIEWS}`, [PREVIEWS]), null);
});
