"use client";

import { api } from "@convex/_generated/api";
import { useQuery } from "convex/react";
import { ChevronRight, Mail, Plug } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

import { AppTile, type ConnectedApp } from "@/components/brand-logos";
import { TabsContent } from "@/components/ui/tabs";
import { useActiveTeam } from "@/lib/team-context";
import { cn } from "@/lib/utils";

import { EmailCard } from "./email-card";
import { McpSettings } from "./mcp-settings";
import { INTEGRATION_GROUPS, type IntegrationSlug, settingsHref } from "./settings-pages";
import { SettingsTabs } from "./settings-shell";
import { LIST_ROW_LINK, LIST_ROWS } from "@/components/ui/item-list";

/**
 * A tab holding one app shows that app's page right in the tab, so there is nothing more
 * to click: AI Apps shows MCP, Sending Email shows Email. Dropbox keeps its own page, as
 * it has tabs of its own (which would fight this page's for the address).
 */
const SHOWN_IN_TAB: Partial<Record<IntegrationSlug, () => ReactNode>> = {
  mcp: McpSettings,
  email: EmailCard,
};

/** Where an app stands for this team: connected, not yet, or not set up on this dashboard. */
type AppState = "connected" | "off" | "unavailable";

/** How each state reads beside an app. "Off" says nothing: the row itself invites a click. */
const STATE_TEXT: Record<AppState, string | null> = {
  connected: "Connected",
  off: null,
  unavailable: "Not set up on this dashboard yet",
};

/** Apps without a logo of their own get a quiet icon on the same soft tile. */
const PLAIN_ICONS: Partial<Record<IntegrationSlug, ReactNode>> = {
  mcp: <Plug className="size-4" />,
  email: <Mail className="size-4" />,
};

function AppMark({ slug }: { slug: IntegrationSlug }) {
  const plain = PLAIN_ICONS[slug];
  if (plain) {
    return (
      <span
        aria-hidden="true"
        className="bg-muted text-muted-foreground flex size-9 shrink-0 items-center justify-center rounded-lg"
      >
        {plain}
      </span>
    );
  }
  return <AppTile app={slug as ConnectedApp} small />;
}

/**
 * Each app's state, worked out from the same queries its own page reads, so the list and
 * the page never disagree. An app still loading has no state yet (undefined).
 */
function useAppStates(): Partial<Record<IntegrationSlug, AppState>> {
  const team = useActiveTeam();
  const args = { organizationId: team.id };
  const slack = useQuery(api.integrations.slack.forTeam, args);
  const discord = useQuery(api.integrations.discord.forTeam, args);
  const telegram = useQuery(api.integrations.telegram.forTeam, args);
  const teams = useQuery(api.integrations.microsoftTeams.forTeam, args);
  const zoom = useQuery(api.integrations.zoom.forTeam, args);
  const meet = useQuery(api.integrations.googleMeet.forTeam, args);
  const microsoft = useQuery(api.integrations.microsoft.forTeam, args);
  const dropbox = useQuery(api.integrations.dropbox.forTeam, args);
  const drive = useQuery(api.integrations.googleDrive.forTeam, args);
  const oneDrive = useQuery(api.integrations.oneDrive.forTeam, args);
  const email = useQuery(api.team.email.get, args);
  const mcp = useQuery(api.mcp.oauth.connections, args);

  const state = (ready: boolean, connected: boolean): AppState =>
    !ready ? "unavailable" : connected ? "connected" : "off";

  return {
    slack: slack ? state(true, slack.connected) : undefined,
    discord: discord ? state(discord.ready, discord.servers.length > 0) : undefined,
    telegram: telegram
      ? state(telegram.ready, telegram.groups.length > 0 || telegram.me !== null)
      : undefined,
    teams: teams ? state(teams.ready, teams.organization !== null) : undefined,
    zoom: zoom ? state(zoom.ready, zoom.wholeAccount !== null || zoom.me !== null) : undefined,
    "google-meet": meet ? state(meet.ready, meet.me !== null) : undefined,
    microsoft: microsoft ? state(microsoft.ready, microsoft.me !== null) : undefined,
    dropbox: dropbox ? state(dropbox.ready, dropbox.me !== null) : undefined,
    "google-drive": drive ? state(drive.ready, drive.me !== null) : undefined,
    onedrive: oneDrive ? state(oneDrive.ready, oneDrive.me !== null) : undefined,
    email: email ? state(true, email.configured) : undefined,
    mcp: mcp ? state(true, mcp.length > 0) : undefined,
  };
}

/** The green dot beside something connected. */
function ConnectedDot({ label }: { label?: string }) {
  return (
    <span
      aria-hidden={label ? undefined : true}
      aria-label={label}
      role={label ? "img" : undefined}
      className="size-1.5 shrink-0 rounded-full bg-emerald-500"
    />
  );
}

/**
 * The Integrations page: every app the team can connect, one tab per group so the page
 * never runs long, each app opening a page of its own. Modelled on Linear's Integrations
 * settings; a tab with something connected in it carries a green dot.
 */
export function IntegrationsList() {
  const states = useAppStates();
  return (
    <SettingsTabs
      label="Integrations"
      tabs={INTEGRATION_GROUPS.map((group) => ({
        id: group.id,
        label: group.label,
        mark: group.apps.some((app) => states[app.slug] === "connected") ? (
          <ConnectedDot label="Something connected" />
        ) : undefined,
      }))}
    >
      {INTEGRATION_GROUPS.map((group) => {
        const only = group.apps.length === 1 ? group.apps[0] : null;
        const Shown = only ? SHOWN_IN_TAB[only.slug] : undefined;
        if (only && Shown) {
          return (
            <TabsContent key={group.id} value={group.id}>
              <section aria-label={only.title} className="flex flex-col gap-8">
                <div className="flex items-center gap-3" data-integration={only.slug}>
                  <AppMark slug={only.slug} />
                  <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <h2 className="text-sm font-medium">{only.title}</h2>
                    <p className="text-muted-foreground text-sm">{only.description}</p>
                  </div>
                  {states[only.slug] === "connected" && (
                    <span className="flex shrink-0 items-center gap-1.5 text-xs">
                      <ConnectedDot />
                      Connected
                    </span>
                  )}
                </div>
                <Shown />
              </section>
            </TabsContent>
          );
        }
        return (
          <TabsContent key={group.id} value={group.id}>
            <ul className={LIST_ROWS} aria-label={group.label}>
              {group.apps.map((app) => {
                const state = states[app.slug];
                const text = state ? STATE_TEXT[state] : null;
                return (
                  <li key={app.slug}>
                    <Link
                      href={settingsHref(app.slug)}
                      data-integration={app.slug}
                      className={`${LIST_ROW_LINK} focus-visible:ring-ring/50 flex items-center gap-3 outline-none focus-visible:ring-3`}
                    >
                      <AppMark slug={app.slug} />
                      {/* On a phone the state goes under the words instead of squeezing them. */}
                      <span className="flex min-w-0 flex-1 flex-col gap-1 sm:flex-row sm:items-center sm:gap-3">
                        <span className="flex min-w-0 flex-col gap-0.5 sm:flex-1">
                          <span className="text-sm font-medium">{app.title}</span>
                          {/* Two lines at most, never cut short beside a state like Connected. */}
                          <span
                            data-description
                            className="text-muted-foreground line-clamp-2 text-sm"
                          >
                            {app.description}
                          </span>
                        </span>
                        {text && (
                          <span
                            data-state={state}
                            className={cn(
                              "shrink-0 text-xs",
                              state === "connected"
                                ? "text-foreground flex items-center gap-1.5"
                                : "text-muted-foreground",
                            )}
                          >
                            {state === "connected" && <ConnectedDot />}
                            {text}
                          </span>
                        )}
                      </span>
                      <ChevronRight
                        className="text-muted-foreground size-4 shrink-0"
                        aria-hidden="true"
                      />
                    </Link>
                  </li>
                );
              })}
            </ul>
          </TabsContent>
        );
      })}
    </SettingsTabs>
  );
}
