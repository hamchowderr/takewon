import { describe, expect, it } from "vitest";
import nextConfig from "../../next.config";
import {
  CHAT_APP_FRAME_ANCESTORS,
  DISCORD_ACTIVITY_HEADERS,
  SECURITY_HEADERS,
  UPLOAD_PAGE_HEADERS,
} from "./security-headers";

const header = (key: string) => SECURITY_HEADERS.find((each) => each.key === key)?.value;

describe("security headers", () => {
  it("every page and route sends them; only the upload pages may be framed by the chat apps", async () => {
    const rules = await nextConfig.headers!();
    expect(rules.slice(0, 3)).toEqual([
      { source: "/:path((?!upload/|discord-activity$).*)", headers: SECURITY_HEADERS },
      { source: "/upload/:token", headers: UPLOAD_PAGE_HEADERS },
      { source: "/discord-activity", headers: DISCORD_ACTIVITY_HEADERS },
    ]);
    const everyPage = new RegExp(`^/${"(?!upload/|discord-activity$).*"}$`);
    expect(everyPage.test("/library")).toBe(true);
    expect(everyPage.test("/discord-activity-not")).toBe(true);
    expect(everyPage.test("/discord-activity")).toBe(false);
    expect(everyPage.test("/upload/abc")).toBe(false);
  });

  it("the Discord Activity may be shown by Discord only, and opens from Discord's launch address", async () => {
    const csp = DISCORD_ACTIVITY_HEADERS.find(
      (each) => each.key === "Content-Security-Policy",
    )!.value;
    expect(csp).toBe(
      "frame-ancestors 'self' https://discord.com https://*.discord.com https://*.discordsays.com",
    );
    expect(DISCORD_ACTIVITY_HEADERS.find((each) => each.key === "X-Frame-Options")).toBeUndefined();
    const redirects = await nextConfig.redirects!();
    expect(redirects).toEqual([
      expect.objectContaining({
        source: "/",
        destination: "/discord-activity",
        permanent: false,
        has: [
          { type: "query", key: "frame_id" },
          { type: "query", key: "instance_id" },
        ],
      }),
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

  it("the service worker is never kept stale and only runs the site's own code", async () => {
    const rules = await nextConfig.headers!();
    const worker = rules.find((rule) => rule.source === "/sw.js");
    expect(worker?.headers).toEqual(
      expect.arrayContaining([
        { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
        { key: "Content-Security-Policy", value: "default-src 'self'; script-src 'self'" },
      ]),
    );
    expect(rules).toHaveLength(4);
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
