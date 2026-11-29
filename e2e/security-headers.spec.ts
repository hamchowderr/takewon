import { expect, test } from "./test";

// The headers in src/lib/security-headers.ts reach the browser on real pages.
test("pages can't be framed by another site and send the security headers", async ({ page }) => {
  const response = await page.goto("/sign-in");
  const headers = response!.headers();
  expect(headers["x-frame-options"]).toBe("DENY");
  expect(headers["content-security-policy"]).toContain("frame-ancestors 'none'");
  expect(headers["x-content-type-options"]).toBe("nosniff");
  expect(headers["referrer-policy"]).toBe("strict-origin-when-cross-origin");
});

test("only the chat apps' upload page may be shown inside the chat apps", async ({ page }) => {
  const response = await page.goto(`/upload/${"0".repeat(48)}`);
  const headers = response!.headers();
  expect(headers["x-frame-options"]).toBeUndefined();
  expect(headers["content-security-policy"]).toContain("https://*.slack.com");
  expect(headers["content-security-policy"]).not.toContain("frame-ancestors 'none'");
  expect(headers["referrer-policy"]).toBe("strict-origin-when-cross-origin");
});
