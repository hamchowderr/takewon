"use client";

import { AccountCard } from "./account-card";
import { BrollCard } from "./broll-card";
import { McpSettings } from "./mcp-settings";
import { PlanSettings } from "./plan-card";
import { SelfHostedOnly } from "./self-hosted-only";
import { ToolkitCard } from "./toolkit-card";
import { IntegrationsList } from "./integrations-list";
import { type IntegrationSlug, SELF_HOSTED_ONLY, type SettingsSlug } from "./settings-pages";
import {
  AgentSettings,
  CaptionsSettings,
  DiscordSettings,
  EditorsSettings,
  EmailSettings,
  MotionSettings,
  NotificationsSettings,
  SlackSettings,
  TeamSettings,
} from "./settings-view";
import { DropboxCard } from "./dropbox-card";
import { GoogleDriveCard } from "./google-drive-card";
import { GoogleMeetCard } from "./google-meet-card";
import { MicrosoftCard } from "./microsoft-card";
import { OneDriveCard } from "./onedrive-card";
import { TelegramCard } from "./telegram-card";
import { TeamsCard } from "./teams-card";
import { ZoomCard } from "./zoom-card";

const SECTIONS: Record<SettingsSlug, () => React.ReactNode> = {
  account: AccountCard,
  captions: CaptionsSettings,
  broll: BrollCard,
  motion: MotionSettings,
  editors: EditorsSettings,
  agent: AgentSettings,
  toolkit: ToolkitCard,
  notifications: NotificationsSettings,
  team: TeamSettings,
  integrations: IntegrationsList,
  plan: PlanSettings,
};

const APPS: Record<IntegrationSlug, () => React.ReactNode> = {
  email: EmailSettings,
  slack: SlackSettings,
  discord: DiscordSettings,
  telegram: TelegramCard,
  zoom: ZoomCard,
  "google-meet": GoogleMeetCard,
  microsoft: MicrosoftCard,
  teams: TeamsCard,
  dropbox: DropboxCard,
  "google-drive": GoogleDriveCard,
  onedrive: OneDriveCard,
  mcp: McpSettings,
};

/** One page of settings. */
export function SettingsSection({ slug }: { slug: SettingsSlug }) {
  const Section = SECTIONS[slug];
  if (SELF_HOSTED_ONLY.includes(slug)) {
    return (
      <SelfHostedOnly>
        <Section />
      </SelfHostedOnly>
    );
  }
  return <Section />;
}

/** One app's page under Integrations. */
export function IntegrationSection({ slug }: { slug: IntegrationSlug }) {
  const App = APPS[slug];
  return <App />;
}
