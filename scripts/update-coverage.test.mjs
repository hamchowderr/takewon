import assert from "node:assert/strict";
import { test } from "node:test";

import { buildDateIn, coverageWarning } from "./update-coverage.mjs";

const UNTIL = Date.UTC(2026, 11, 4) / 1000;
const paid = { updatesUntil: UNTIL, features: ["sharing", "client_review"] };

test("reads the stamped release date, and none from an unstamped clone", () => {
  assert.equal(buildDateIn("export const BUILD_DATE: number | null = 1796428800;"), 1796428800);
  assert.equal(buildDateIn("export const BUILD_DATE: number | null = null;"), null);
});

test("warns before pushing a version the key's updates don't cover", () => {
  const warning = coverageWarning(UNTIL + 86_400, paid);
  assert.match(
    warning,
    /came out on Dec 5, 2026, after your licence key's updates ended on Dec 4, 2026/,
  );
  assert.match(warning, /commits\/main\/\?until=2026-12-04/);
});

test("says nothing when the key covers it, has no end, or nothing is known", () => {
  assert.equal(coverageWarning(UNTIL, paid), null);
  assert.equal(
    coverageWarning(UNTIL + 86_400, { updatesUntil: null, features: ["automation_folders"] }),
    null,
  );
  assert.equal(coverageWarning(null, paid), null);
  assert.equal(coverageWarning(UNTIL + 86_400, null), null);
  // Gates off, or no paid features to lose.
  assert.equal(coverageWarning(UNTIL + 86_400, { updatesUntil: UNTIL, features: [] }), null);
});
