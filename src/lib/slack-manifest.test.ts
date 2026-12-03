import { describe, expect, test } from "vitest";

import { createSlackAppUrl, slackManifest } from "./slack-manifest";

describe("the Slack app manifest", () => {
  test("sends events and button presses to this dashboard", () => {
    const manifest = slackManifest("https://dash.example.test/");
    expect(manifest.settings.event_subscriptions.request_url).toBe(
      "https://dash.example.test/api/slack/events",
    );
    expect(manifest.settings.interactivity.request_url).toBe(
      "https://dash.example.test/api/slack/events",
    );
    expect(manifest.oauth_config.scopes.bot).toEqual(
      expect.arrayContaining([
        "app_mentions:read",
        "chat:write",
        "team.billing:read",
        "users:read.email",
        "channels:read",
        "channels:join",
      ]),
    );
    // Slack does not allow an app to post under a person's own name and picture.
    expect(manifest.oauth_config.scopes.bot).not.toContain("chat:write.customize");
    expect(manifest.settings.event_subscriptions.bot_events).toContain("app_mention");
  });

  test("lets the upload page open in Slack's side panel, and the app save files sent to it", () => {
    const manifest = slackManifest("https://app.example.test");
    expect(manifest.features.rich_previews).toEqual({
      is_active: true,
      entity_types: ["slack#/entities/file"],
      domain_allowlist: ["app.example.test"],
    });
    expect(manifest.settings.event_subscriptions.bot_events).toContain("entity_details_requested");
    expect(manifest.settings.event_subscriptions.bot_events).toEqual(
      expect.arrayContaining(["app_uninstalled", "tokens_revoked"]),
    );
    expect(manifest.oauth_config.scopes.bot).toContain("files:read");
    expect(manifest.oauth_config.scopes.bot).toContain("files:write");
  });

  test("names the app and its bot takewon", () => {
    const manifest = slackManifest("https://d.test");
    expect(manifest.display_information.name).toBe("takewon");
    expect(manifest.features.bot_user.display_name).toBe("takewon");
  });

  test("opens Slack's create-an-app page with the manifest filled in", () => {
    const url = new URL(createSlackAppUrl("https://d.test"));
    expect(url.origin + url.pathname).toBe("https://api.slack.com/apps");
    expect(url.searchParams.get("new_app")).toBe("1");
    expect(JSON.parse(url.searchParams.get("manifest_json") ?? "")).toEqual(
      slackManifest("https://d.test"),
    );
  });
});
