import { afterEach, expect, test } from "vitest";

import { randomHex } from "./crypto";
import { googleReady } from "./googleOAuth";

afterEach(() => {
  delete process.env.GOOGLE_MEET_CLIENT_ID;
  delete process.env.GOOGLE_MEET_CLIENT_SECRET;
});

test("Google is ready once its app's id and secret are both set", () => {
  expect(googleReady()).toBe(false);
  process.env.GOOGLE_MEET_CLIENT_ID = "id";
  expect(googleReady()).toBe(false);
  process.env.GOOGLE_MEET_CLIENT_SECRET = "secret";
  expect(googleReady()).toBe(true);
});

test("random names are new each time and the length asked for", () => {
  expect(randomHex()).toMatch(/^[0-9a-f]{48}$/);
  expect(randomHex(5)).toHaveLength(10);
  expect(randomHex()).not.toBe(randomHex());
});
