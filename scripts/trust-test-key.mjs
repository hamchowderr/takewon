#!/usr/bin/env node
// Lets the browser tests' own backend trust the test signing key
// (packages/license/test/vectors.json), so it runs as a self-hosted copy with a paid
// licence key: teammates, approvals and client review on. Writes the key into
// convex/lib/trustedKeys.ts; `--undo` empties it again. playwright.config.ts runs it
// before the backend starts and e2e/global-teardown.ts undoes it.
//
//   node scripts/trust-test-key.mjs
//   node scripts/trust-test-key.mjs --undo
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

export const FILE = fileURLToPath(new URL("../convex/lib/trustedKeys.ts", import.meta.url));
const VECTORS = fileURLToPath(new URL("../packages/license/test/vectors.json", import.meta.url));

/** The file's text with these keys as the trusted ones. */
export function stamp(source, keys) {
  const line = /export const TRUSTED_TEST_KEYS: Readonly<Record<string, string>> = \{.*\};/;
  if (!line.test(source)) {
    throw new Error("TRUSTED_TEST_KEYS line not found in convex/lib/trustedKeys.ts");
  }
  return source.replace(
    line,
    `export const TRUSTED_TEST_KEYS: Readonly<Record<string, string>> = ${JSON.stringify(keys)};`,
  );
}

/** The test key pair's public half, by its key id. */
export function testKey() {
  const { kid, publicKey } = JSON.parse(readFileSync(VECTORS, "utf8"));
  return { [kid]: publicKey };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const undo = process.argv[2] === "--undo";
  const source = readFileSync(FILE, "utf8");
  const next = stamp(source, undo ? {} : testKey());
  if (next !== source) writeFileSync(FILE, next);
}
