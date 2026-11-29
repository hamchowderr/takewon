import { PRODUCT_NAME } from "@takewon/automation-core";

/** Where a team's Slack app sends everything: the dashboard's own address. */
export function slackEventsUrl(origin: string): string {
  return `${origin.replace(/\/$/, "")}/api/slack/events`;
}

/**
 * The Slack app manifest for a team's own agent app: the bot, what it may read and post,
 * and where Slack sends events and button presses. Nothing in it is secret.
 */
export function slackManifest(origin: string) {
  const url = slackEventsUrl(origin);
  // The app and its bot carry the product's name, whichever team makes it.
  const name = PRODUCT_NAME;
  return {
    display_information: {
      name,
      description:
        "Builds and runs your team's video automations, and answers questions about them.",
      background_color: "#1f2937",
    },
    features: {
      app_home: {
        home_tab_enabled: false,
        messages_tab_enabled: true,
        messages_tab_read_only_enabled: false,
      },
      bot_user: { display_name: name, always_online: true },
      // The upload page the agent sends opens in Slack's side panel (a Work Object embed)
      // rather than the browser. A team's own app may use embeds in its own workspace.
      rich_previews: {
        is_active: true,
        entity_types: ["slack#/entities/file"],
        domain_allowlist: [new URL(origin).host],
      },
    },
    oauth_config: {
      scopes: {
        bot: [
          // Being tagged, and the messages around it, in channels and DMs.
          "app_mentions:read",
          "channels:history",
          "groups:history",
          "im:history",
          "im:read",
          "im:write",
          // Answering, and posting review activity to the channel the team picks.
          "chat:write",
          // Copying a teammate's review reply under their own name and picture.
          "chat:write.customize",
          "channels:read",
          "groups:read",
          "channels:join",
          "reactions:write",
          // Telling who wrote: their email address is how the dashboard knows them.
          "users:read",
          "users:read.email",
          // Saving a video someone sends the app, straight to the team's storage.
          "files:read",
          // Sending a clip or picture the agent made, so it plays right in the channel.
          "files:write",
        ],
      },
    },
    settings: {
      event_subscriptions: {
        request_url: url,
        bot_events: [
          "app_mention",
          "message.channels",
          "message.groups",
          "message.im",
          // Someone opened the upload page's card: Slack asks what to show in the panel.
          "entity_details_requested",
        ],
      },
      interactivity: { is_enabled: true, request_url: url },
      org_deploy_enabled: false,
      socket_mode_enabled: false,
      token_rotation_enabled: false,
    },
  };
}

/** Opens Slack's "create an app" page with the manifest filled in. */
export function createSlackAppUrl(origin: string): string {
  const manifest = JSON.stringify(slackManifest(origin));
  return `https://api.slack.com/apps?new_app=1&manifest_json=${encodeURIComponent(manifest)}`;
}
