import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { FILE, stamp, toSeconds } from "./stamp-build-date.mjs";

test("reads Unix seconds and ISO dates, and nothing else", () => {
  assert.equal(toSeconds("1767225600"), 1767225600);
  assert.equal(toSeconds("2026-01-01T00:00:00Z"), 1767225600);
  assert.equal(toSeconds("soon"), null);
  assert.equal(toSeconds(""), null);
});

test("writes the date into the checked-in file, and again over an earlier one", () => {
  const source = readFileSync(FILE, "utf8");
  assert.match(source, /BUILD_DATE: number \| null = null;/);
  const once = stamp(source, 1767225600);
  assert.match(once, /BUILD_DATE: number \| null = 1767225600;/);
  assert.match(stamp(once, 1767312000), /BUILD_DATE: number \| null = 1767312000;/);
});

test("refuses a file without the date line", () => {
  assert.throws(() => stamp("export const X = 1;", 1), /BUILD_DATE line not found/);
});
