import { describe, expect, it } from "vitest";
import nextConfig from "../../next.config";
import {
  CHAT_APP_FRAME_ANCESTORS,
  SECURITY_HEADERS,
  UPLOAD_PAGE_HEADERS,
} from "./security-headers";

const header = (key: string) => SECURITY_HEADERS.find((each) => each.key === key)?.value;

describe("security headers", () => {
  it("every page and route sends them; only the upload page may be framed by the chat apps", async () => {
    const rules = await nextConfig.headers!();
    expect(rules).toEqual([
      { source: "/:path((?!upload/).*)", headers: SECURITY_HEADERS },
      { source: "/upload/:token", headers: UPLOAD_PAGE_HEADERS },
    ]);
  });

  it("the upload page lets Slack, Teams and Telegram show it, and nobody else", () => {
    const csp = UPLOAD_PAGE_HEADERS.find((each) => each.key === "Content-Security-Policy")!.value;
    // Slack's panel stays blank unless all of these are there.
    for (const origin of [
      "https://*.slack.com",
      "https://*.slack-gov.com",
      "https://*.slack-mcps.com",
      "https://slack-mcps-host.com",
    ]) {
      expect(csp).toContain(origin);
    }
    expect(csp).toContain("https://teams.microsoft.com");
    expect(csp).toContain("https://web.telegram.org");
    expect(csp).not.toContain("discord");
    expect(csp).not.toContain("*;");
    expect(
      CHAT_APP_FRAME_ANCESTORS.every((one) => one === "'self'" || one.startsWith("https://")),
    ).toBe(true);
    expect(UPLOAD_PAGE_HEADERS.find((each) => each.key === "X-Frame-Options")).toBeUndefined();
    expect(UPLOAD_PAGE_HEADERS.find((each) => each.key === "Referrer-Policy")?.value).toBe(
      "strict-origin-when-cross-origin",
    );
  });

  it("no other site can frame the dashboard", () => {
    expect(header("Content-Security-Policy")).toContain("frame-ancestors 'none'");
    expect(header("X-Frame-Options")).toBe("DENY");
  });

  it("share links in the address never reach other sites", () => {
    expect(header("Referrer-Policy")).toBe("strict-origin-when-cross-origin");
  });

  it("the microphone still works for speaking to the agent", () => {
    expect(header("Permissions-Policy")).toContain("microphone=(self)");
  });
});
