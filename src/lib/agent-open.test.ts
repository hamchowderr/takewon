import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { windowWidth } from "@/test/media";

import { showAgent } from "./agent-open";

/** The agent left open is remembered for good beside the page, but not where it covers the page. */
describe("remembering the agent was open", () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });
  afterEach(() => vi.unstubAllGlobals());

  test("on a wide screen, it is remembered for next time", () => {
    windowWidth(1440);
    showAgent(true);
    expect(localStorage.getItem("takewon-agent-open")).toBe("1");
  });

  test("on a phone, opening the app again shows Home, not the agent", () => {
    windowWidth(390);
    showAgent(true);
    expect(localStorage.getItem("takewon-agent-open")).toBeNull();
    expect(sessionStorage.getItem("takewon-agent-open")).toBe("1");
  });
});
