"use client";

import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import { useMutation, useQuery } from "convex/react";

import { DropboxLogo } from "@/components/brand-logos";

import { CloudDriveSend } from "./cloud-drive-send";

/**
 * "Send to Dropbox": when on, each finished run's files also go to a Dropbox folder.
 * Shows only once someone has connected Dropbox in Settings.
 */
export function DropboxSend({ automationId }: { automationId: Id<"automations"> }) {
  const state = useQuery(api.integrations.dropbox.forAutomation, { automationId });
  const setSend = useMutation(api.integrations.dropbox.setSend);
  return (
    <CloudDriveSend
      drive="Dropbox"
      slug="dropbox"
      logo={<DropboxLogo className="size-4 shrink-0 text-[#0061FF]" />}
      state={state}
      setSend={(args) => setSend({ automationId, ...args })}
      editFolder
    />
  );
}
