"use client";

import Link from "next/link";

import { AppTile, type ConnectedApp } from "@/components/brand-logos";
import { useAppStates } from "@/components/settings/app-states";
import { type IntegrationSlug, settingsHref } from "@/components/settings/settings-pages";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";

/**
 * The apps whose recordings and footage come into the Library by themselves. Teams
 * recordings come through the Microsoft 365 connection, so that row shows the Teams logo.
 */
const RECORDING_APPS: { slug: IntegrationSlug; tile: ConnectedApp; name: string }[] = [
  { slug: "zoom", tile: "zoom", name: "Zoom" },
  { slug: "microsoft", tile: "teams", name: "Microsoft Teams" },
  { slug: "google-meet", tile: "google-meet", name: "Google Meet" },
  { slug: "google-drive", tile: "google-drive", name: "Google Drive" },
  { slug: "dropbox", tile: "dropbox", name: "Dropbox" },
  { slug: "onedrive", tile: "onedrive", name: "OneDrive" },
];

/**
 * Under an upload trigger: where its files can come from, each app with whether it is
 * connected and a link to connect it, so nobody wonders how a Zoom call gets here.
 */
export function UploadSources() {
  const states = useAppStates();
  return (
    <Field>
      <FieldLabel id="upload-sources">Where uploads come from</FieldLabel>
      <FieldDescription>
        Recordings from a connected app come into the Library by themselves and start it like any
        upload. So do files added from this computer, a pasted link or a chat app.
      </FieldDescription>
      <ul className="grid gap-1" aria-labelledby="upload-sources">
        {RECORDING_APPS.map((app) => {
          const state = states[app.slug];
          return (
            <li
              key={app.slug}
              data-source={app.slug}
              className="bg-background flex items-center gap-3 rounded-md py-1 pr-1 pl-1.5 text-sm"
            >
              <AppTile app={app.tile} small />
              <span className="min-w-0 flex-1 truncate">{app.name}</span>
              {state === "connected" ? (
                <span className="flex shrink-0 items-center gap-1.5 pr-2 text-xs">
                  <span aria-hidden="true" className="size-1.5 rounded-full bg-emerald-500" />
                  Connected
                </span>
              ) : state === "unavailable" ? (
                <span className="text-muted-foreground shrink-0 pr-2 text-xs">
                  Not set up on this dashboard
                </span>
              ) : (
                <Button asChild variant="ghost" size="sm">
                  <Link href={settingsHref(app.slug)} aria-label={`Connect ${app.name}`}>
                    Connect
                  </Link>
                </Button>
              )}
            </li>
          );
        })}
      </ul>
    </Field>
  );
}
