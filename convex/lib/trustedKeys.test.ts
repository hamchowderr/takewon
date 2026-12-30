import { expect, test } from "vitest";
import { TRUSTED_TEST_KEYS } from "./trustedKeys";

// Only the browser tests' own backend trusts the test key, for the length of a run
// (scripts/trust-test-key.mjs). The code, and every release built from it, trusts none.
test("the code trusts no test key", () => {
  expect(TRUSTED_TEST_KEYS).toEqual({});
});
