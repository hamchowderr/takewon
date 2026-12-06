/**
 * The settings menu, grouped the way the sidebar lists it, and the apps on the
 * Integrations page. Each page has one short line that sits under its title on the page
 * itself (never in the menu). Linear's settings are the model: a short menu, and one
 * Integrations page where every app opens a page of its own.
 */
export const SETTINGS_GROUPS = [
  {
    label: "You",
    pages: [
      {
        slug: "account",
        title: "Account",
        description:
          "Your photo, name, job title, time zone, email address and password, and where you sign in.",
      },
      {
        slug: "notifications",
        title: "Notifications",
        description: "What you hear about, and how, from your team's work and from takewon itself.",
      },
    ],
  },
  {
    label: "Team",
    pages: [
      {
        slug: "team",
        title: "Members",
        description: "Who is on the team and what they can do.",
      },
      {
        slug: "integrations",
        title: "Integrations",
        description: "The apps your team works with. Open one to connect it or change it.",
      },
    ],
  },
  {
    label: "Look",
    pages: [
      {
        slug: "captions",
        title: "Captions",
        description:
          "How captions read and look. Every caption step uses these unless it is told otherwise.",
      },
      {
        slug: "motion",
        title: "Motion",
        description: "How motion graphics and sound effects look. Every motion step uses these.",
      },
    ],
  },
  {
    label: "Automations",
    pages: [
      {
        slug: "toolkit",
        title: "Toolkit",
        description:
          "What does the media work and keeps your files. Ours by default; your own any time.",
      },
      {
        slug: "agent",
        title: "Agent",
        description: "How the agent builds automations for your team, in every chat.",
      },
      {
        slug: "broll",
        title: "B-Roll",
        description: "Where cutaway footage comes from: your own library first, then free stock.",
      },
      {
        slug: "editors",
        title: "Video Editors",
        description: "Where your team finishes videos. Runs with cuts can open in these.",
      },
    ],
  },
  {
    label: "This Copy",
    pages: [
      {
        slug: "plan",
        title: "Plan & Usage",
        description: "Your takewon edition, the licence key it runs on, and what the key unlocks.",
      },
    ],
  },
] as const;

/**
 * Settings pages only a self-hosted copy has. On hosted, the toolkit is run for every team
 * and nobody sets one up, so its page is left out of the menu and its address sends people
 * to their account. The operator looks after the lent toolkit from Platform Admin.
 */
export const SELF_HOSTED_ONLY: readonly string[] = ["toolkit", "plan"];

/** The settings menu for an edition: hosted leaves out the self-hosted-only pages. */
export function settingsGroupsFor(hosted: boolean) {
  if (!hosted) return SETTINGS_GROUPS.map((group) => ({ ...group, pages: [...group.pages] }));
  return SETTINGS_GROUPS.map((group) => ({
    ...group,
    pages: group.pages.filter((page) => !SELF_HOSTED_ONLY.includes(page.slug)),
  })).filter((group) => group.pages.length > 0);
}

/** The apps on the Integrations page, in the groups it lists them under. */
export const INTEGRATION_GROUPS = [
  {
    id: "chat",
    label: "Chat",
    apps: [
      {
        slug: "slack",
        title: "Slack",
        description: "Talk to the agent in Slack. It runs on your own Slack app.",
      },
      {
        slug: "discord",
        title: "Discord",
        description: "Talk to the agent in your Discord server.",
      },
      {
        slug: "telegram",
        title: "Telegram",
        description:
          "Talk to the agent and get alerts in Telegram, with Approve right in the chat.",
      },
      {
        slug: "teams",
        title: "Microsoft Teams",
        description: "Talk to the agent in Teams, and get alerts in a channel.",
      },
    ],
  },
  {
    id: "meetings",
    label: "Meeting Recordings",
    apps: [
      {
        slug: "zoom",
        title: "Zoom",
        description: "Meeting recordings come into the Library by themselves, ready to clip.",
      },
      {
        slug: "google-meet",
        title: "Google Meet",
        description: "Meet recordings come into the Library by themselves, ready to clip.",
      },
      {
        slug: "microsoft",
        title: "Microsoft 365",
        description: "Teams meeting recordings come into the Library by themselves, ready to clip.",
      },
    ],
  },
  {
    id: "files",
    label: "Files",
    apps: [
      {
        slug: "dropbox",
        title: "Dropbox",
        description:
          "Footage in the folders you pick comes into the Library; finished clips can go back.",
      },
      {
        slug: "google-drive",
        title: "Google Drive",
        description:
          "Footage in the folders you pick comes into the Library; finished clips can go back.",
      },
      {
        slug: "onedrive",
        title: "OneDrive",
        description:
          "Footage in the folders you pick comes into the Library; finished clips can go back.",
      },
    ],
  },
  {
    id: "ai-apps",
    label: "AI Apps",
    apps: [
      {
        slug: "mcp",
        title: "MCP",
        description:
          "Connect Claude, ChatGPT, Cursor and other AI apps to your automations through MCP.",
      },
    ],
  },
  {
    id: "email",
    label: "Sending Email",
    apps: [
      {
        slug: "email",
        title: "Email",
        description:
          "Every email the dashboard sends, from alerts to invitations, goes out through toSend.",
      },
    ],
  },
] as const;

type SettingsPage = (typeof SETTINGS_GROUPS)[number]["pages"][number];
type Integration = (typeof INTEGRATION_GROUPS)[number]["apps"][number];

export const SETTINGS_PAGES: readonly SettingsPage[] = SETTINGS_GROUPS.flatMap(
  (group): readonly SettingsPage[] => group.pages,
);

export const INTEGRATIONS: readonly Integration[] = INTEGRATION_GROUPS.flatMap(
  (group): readonly Integration[] => group.apps,
);

export type SettingsSlug = SettingsPage["slug"];
export type IntegrationSlug = Integration["slug"];

export const settingsPage = (slug: string) => SETTINGS_PAGES.find((page) => page.slug === slug);
export const integration = (slug: string) => INTEGRATIONS.find((app) => app.slug === slug);

/** The Integrations tab an app sits in, and the address that opens the page on it. */
export function integrationsTabHref(slug: IntegrationSlug): string {
  const index = INTEGRATION_GROUPS.findIndex((group) =>
    group.apps.some((app) => app.slug === slug),
  );
  // The first tab is what the page opens on, so its address names no tab.
  return index <= 0
    ? "/settings/integrations"
    : `/settings/integrations?tab=${INTEGRATION_GROUPS[index].id}`;
}

/** Where a team points at its own toolkit, or goes back to ours. */
export const TOOLKIT_SETTINGS = "/settings/toolkit";

/** Where a settings page or an app's page lives. */
export const settingsHref = (slug: SettingsSlug | IntegrationSlug) =>
  integration(slug) ? `/settings/integrations/${slug}` : `/settings/${slug}`;

/**
 * What a settings address shows: the page (or app) for its title and line, and the menu
 * item that stays lit. An app's page lights Integrations, the way Linear's do.
 */
export function settingsLocation(pathname: string) {
  const [, , first = "", second = ""] = pathname.split("/");
  if (first === "integrations" && second) {
    const app = integration(second);
    return app ? { page: app, menu: "integrations" as SettingsSlug, app: app.slug } : null;
  }
  const page = settingsPage(first);
  return page ? { page, menu: page.slug, app: null } : null;
}

/**
 * Video Links was never an app to connect: its cookies sign the toolkit in to sites when a
 * link is pasted, so they moved beside Paste a link in the Library, as Site Sign-Ins.
 */
export const SITE_SIGN_INS_HREF = "/library?open=site-sign-ins";
const LEFT_SETTINGS: Record<string, string> = {
  "video-links": SITE_SIGN_INS_HREF,
};

/** Addresses settings used to have, and the page each now lives on. */
const MOVED: Record<string, SettingsSlug | IntegrationSlug> = {
  runs: "toolkit",
  jobs: "toolkit",
  failures: "toolkit",
  chat: "slack",
  members: "team",
  "ai-agents": "mcp",
};

/**
 * The address an old one (`/settings/slack`, `/settings/chat`) or an old section link
 * (`#jobs`) now lives at. Anything unknown opens Account.
 */
export function settingsPathFor(hashOrSlug: string): string {
  const id = hashOrSlug.replace(/^#/, "");
  if (LEFT_SETTINGS[id]) return LEFT_SETTINGS[id];
  const known = settingsPage(id)?.slug ?? integration(id)?.slug ?? MOVED[id];
  return settingsHref(known ?? "account");
}
