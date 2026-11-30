import { afterEach, vi } from "vitest";

/**
 * For tests: turns free trials on (hosted edition, 3 days), as they will be once Takewon
 * is sold as a service. They are off unless TRIAL_DAYS is set, so a test about a trial
 * that ended calls this first; the settings go back after each test. Not a function
 * module: the dotted name keeps it out of deploys.
 */
export function turnTrialsOn(days = "3") {
  vi.stubEnv("TAKEWON_EDITION", "hosted");
  vi.stubEnv("TRIAL_DAYS", days);
}

afterEach(() => {
  vi.unstubAllEnvs();
});
