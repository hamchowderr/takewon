import { execSync } from "node:child_process";

/** Takes the test signing key out of convex/lib/trustedKeys.ts again (see playwright.config.ts). */
export default function globalTeardown() {
  execSync("node scripts/trust-test-key.mjs --undo", { stdio: "inherit" });
}
