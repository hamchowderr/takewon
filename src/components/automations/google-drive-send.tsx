"use client";

import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import { useMutation, useQuery } from "convex/react";

import { GoogleDriveColorLogo } from "@/components/brand-logos";

import { CloudDriveSend } from "./cloud-drive-send";

/**
 * "Send to Google Drive": when on, each finished run's files also go to a Google Drive folder.
 * Shows only once someone has connected Google Drive in Settings.
 */
export function GoogleDriveSend({ automationId }: { automationId: Id<"automations"> }) {
  const state = useQuery(api.integrations.googleDriveSend.forAutomation, { automationId });
  const setSend = useMutation(api.integrations.googleDriveSend.setSend);
  return (
    <CloudDriveSend
      drive="Google Drive"
      slug="google-drive"
      logo={<GoogleDriveColorLogo className="size-4 shrink-0" />}
      state={state}
      setSend={(args) => setSend({ automationId, ...args })}
    />
  );
}
