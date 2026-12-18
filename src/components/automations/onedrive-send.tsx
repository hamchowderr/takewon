"use client";

import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import { useMutation, useQuery } from "convex/react";

import { OneDriveLogo } from "@/components/brand-logos";

import { CloudDriveSend } from "./cloud-drive-send";

/**
 * "Send to OneDrive": when on, each finished run's files also go to a OneDrive folder.
 * Shows only once someone has connected OneDrive in Settings.
 */
export function OneDriveSend({ automationId }: { automationId: Id<"automations"> }) {
  const state = useQuery(api.integrations.oneDriveSend.forAutomation, { automationId });
  const setSend = useMutation(api.integrations.oneDriveSend.setSend);
  return (
    <CloudDriveSend
      drive="OneDrive"
      slug="onedrive"
      logo={<OneDriveLogo className="size-4 shrink-0 text-[#0078D4]" />}
      state={state}
      setSend={(args) => setSend({ automationId, ...args })}
      editFolder
    />
  );
}
