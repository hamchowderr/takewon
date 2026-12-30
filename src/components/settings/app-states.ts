"use client";

import { api } from "@convex/_generated/api";
import { useQuery } from "convex/react";

import { useActiveTeam } from "@/lib/team-context";

import type { IntegrationSlug } from "./settings-pages";

/** Where an app stands for this team: connected, not yet, or not set up on this dashboard. */
export type AppState = "connected" | "off" | "unavailable";

/**
 * Each app's state, worked out from the same queries its own page reads, so the list and
 * the page never disagree. An app still loading has no state yet (undefined).
 */
export function useAppStates(): Partial<Record<IntegrationSlug, AppState>> {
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
