"use client";

import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import { useMutation, useQuery } from "convex/react";
import { toast } from "sonner";

import { GoogleDriveColorLogo } from "@/components/brand-logos";
import { Switch } from "@/components/ui/switch";
import { errorMessage } from "@/lib/catalog";

/**
 * "Send to Google Drive": when on, each finished run's files also go to a folder named
 * after the automation inside a takewon folder in that Drive. Shows only once someone has
 * connected Google Drive in Settings; saved at once, apart from the canvas's own Save.
 */
export function GoogleDriveSend({ automationId }: { automationId: Id<"automations"> }) {
  const state = useQuery(api.googleDriveSend.forAutomation, { automationId });
  const setSend = useMutation(api.googleDriveSend.setSend);
  if (!state) return null;

  async function save(on: boolean) {
    try {
      await setSend({ automationId, on });
    } catch (caught) {
      toast.error(errorMessage(caught, "That could not be changed."));
    }
  }

  return (
    <div className="text-muted-foreground flex items-center gap-2 text-sm" data-google-drive-send>
      <GoogleDriveColorLogo className="size-4 shrink-0" />
      <Switch
        id="google-drive-send"
        checked={state.on}
        disabled={!state.canSwitch}
        onCheckedChange={(on) => void save(on)}
        aria-label="Send finished files to Google Drive"
      />
      <label htmlFor="google-drive-send" className="shrink-0">
        Send to Google Drive
      </label>
      {state.on && (
        <span
          className="text-foreground max-w-56 truncate"
          title={state.mine ? undefined : `Goes to ${state.account}'s Google Drive.`}
        >
          {state.folder}
        </span>
      )}
    </div>
  );
}
