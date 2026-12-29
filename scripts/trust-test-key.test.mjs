import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { FILE, stamp, testKey } from "./trust-test-key.mjs";

test("writes the test key in, and takes it out again", () => {
  const source = readFileSync(FILE, "utf8");
  const trusted = stamp(source, testKey());
  assert.match(
    trusted,
    /TRUSTED_TEST_KEYS: Readonly<Record<string, string>> = \{"test1":"[0-9a-f]+"\};/,
  );
  assert.equal(stamp(trusted, {}), stamp(source, {}));
});

test("refuses a file without the keys line", () => {
  assert.throws(() => stamp("export const X = 1;", {}), /TRUSTED_TEST_KEYS line not found/);
});
