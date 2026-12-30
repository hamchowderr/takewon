/**
 * Public keys this copy trusts beside the built-in ones (PUBLIC_KEYS in @takewon/license).
 * Empty in the code and in every release. scripts/trust-test-key.mjs writes the test key
 * in for the browser tests' own backend, which runs as a self-hosted copy with a paid
 * licence key, and takes it out again when they finish.
 */
export const TRUSTED_TEST_KEYS: Readonly<Record<string, string>> = {};
