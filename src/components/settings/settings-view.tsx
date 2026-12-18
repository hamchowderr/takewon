"use client";

import { TabsContent } from "@/components/ui/tabs";

import { AgentCard } from "./agent-card";
import { modelName, useAgentProfile } from "./agent-profile";
import { AnthropicKeyCard } from "./anthropic-key-card";
import { ChatGptPlanCard } from "./chatgpt-plan-card";
import { CaptionsCard } from "./captions-card";
import { EditorsCard } from "./editors-card";
import { EmailCard } from "./email-card";
import { MotionCard } from "./motion-card";
import { EmailPreferencesCard } from "./email-preferences-card";
import { NotificationsCard } from "./notifications-card";
import { SettingsLoading, SettingsTabs, useTeamSettings } from "./settings-shell";
import { DiscordCard } from "./discord-card";
import { SlackCard } from "./slack-card";
import { TeamCard } from "./team-card";

/** Captions: word fixes, saved styles, and the style for each video shape. */
export function CaptionsSettings() {
  const settings = useTeamSettings();
  if (!settings) return <SettingsLoading />;
  return (
    <CaptionsCard
      captions={settings.captions}
      builtIn={settings.builtInCaptionStyles}
      builtInByShape={settings.builtInByShape}
      font={settings.brand.font}
      canEdit={settings.canEdit}
    />
  );
}

/** Motion: the style motion graphics start from, and the names they show. */
export function MotionSettings() {
  const settings = useTeamSettings();
  if (!settings) return <SettingsLoading />;
  return (
    <MotionCard
      motion={settings.motion}
      presets={settings.motionPresets}
      canEdit={settings.canEdit}
    />
  );
}

/** The editors the team finishes videos in. */
export function EditorsSettings() {
  const settings = useTeamSettings();
  if (!settings) return <SettingsLoading />;
  return <EditorsCard editors={settings.editors} canEdit={settings.canEdit} />;
}

/**
 * Settings → Agent: the model the agent runs on, the platforms it makes clips for when
 * nobody names any, and on a self-hosted copy the team's own Anthropic key. Everything else about the agent
 * (its instructions, skills, what it reads and can do, its versions and Studio) is on the
 * Agent page.
 */
export function AgentSettings() {
  const settings = useTeamSettings();
  const profile = useAgentProfile();
  if (!settings) return <SettingsLoading />;
  const defaultModel =
    profile.status === "ready"
      ? modelName(profile.profile.defaultModel, settings.agentModels)
      : null;
  return (
    <SettingsTabs
      label="Agent"
      tabs={[
        { id: "setup", label: "Setup" },
        // Self-hosted copies only: on the hosted app nobody enters a key or signs in to a
        // plan, and the agent runs on takewon's own.
        ...(settings.anthropicKeyOffered ? [{ id: "key", label: "Your Anthropic Key" }] : []),
        ...(settings.chatgptPlanOffered ? [{ id: "chatgpt", label: "Your ChatGPT Plan" }] : []),
      ]}
    >
      <TabsContent value="setup">
        <AgentCard
          agent={settings.agent}
          models={settings.agentModels}
          mostHouseRules={settings.mostHouseRules}
          canEdit={settings.canEdit}
          defaultModel={defaultModel}
        />
      </TabsContent>
      {settings.anthropicKeyOffered && (
        <TabsContent value="key">
          <AnthropicKeyCard anthropicKey={settings.anthropicKey} canEdit={settings.canEdit} />
        </TabsContent>
      )}
      {settings.chatgptPlanOffered && (
        <TabsContent value="chatgpt">
          <ChatGptPlanCard plan={settings.chatgptPlan} canEdit={settings.canEdit} />
        </TabsContent>
      )}
    </SettingsTabs>
  );
}

/**
 * What each person hears about, in the Inbox and by email, and below it their Email
 * Preferences: emails from Takewon itself, like product news.
 */
export function NotificationsSettings() {
  return (
    <div className="flex flex-col gap-12">
      <NotificationsCard />
      <div id="email-preferences" className="scroll-mt-6">
        <EmailPreferencesCard />
      </div>
    </div>
  );
}

/** The email service the dashboard sends through. */
export function EmailSettings() {
  return <EmailCard />;
}

/** Slack, where the team can talk to the agent. */
export function SlackSettings() {
  return <SlackCard />;
}

/** Discord, where the team can talk to the agent. */
export function DiscordSettings() {
  return <DiscordCard />;
}

/** Who is on the team and what they may do. */
export function TeamSettings() {
  const settings = useTeamSettings();
  if (!settings) return <SettingsLoading />;
  return <TeamCard canEdit={settings.canEdit} />;
}
