import { vi } from "vitest";

// Every Convex test trusts the test key pair (packages/license/test/vectors.json) beside the
// built-in keys, so a test can run as a self-hosted copy with a licence key: see
// licensedCopy() in convex/test.setup.ts.
vi.mock("@takewon/license", async (original) => {
  const { default: v } = await import("../packages/license/test/vectors.json");
  const license = await original<typeof import("@takewon/license")>();
  return { ...license, PUBLIC_KEYS: { ...license.PUBLIC_KEYS, [v.kid]: v.publicKey } };
});
