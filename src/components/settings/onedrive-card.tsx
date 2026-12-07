"use client";

import { api } from "@convex/_generated/api";
import { useMutation, useQuery } from "convex/react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { TabsContent } from "@/components/ui/tabs";
import { errorMessage } from "@/lib/catalog";
import { useActiveTeam } from "@/lib/team-context";

import { OneDriveFolders, OneDriveImports, OneDriveSends } from "./onedrive-folders";
import { filesTabs } from "./files-tabs";
import { SettingsSection, SettingsTabs } from "./settings-shell";

/** What the OneDrive page says when Microsoft sends someone back, by the result in the address. */
export const ONEDRIVE_RESULTS: Record<string, { ok: boolean; text: string }> = {
  connected: { ok: true, text: "Your OneDrive is connected." },
  cancelled: { ok: false, text: "Nothing changed: Microsoft was closed before it finished." },
  expired: { ok: false, text: "That took too long. Press the button again." },
  taken: { ok: false, text: "That OneDrive is already connected to another team." },
  taken_here: {
    ok: false,
    text: "Someone else on the team has already connected that OneDrive.",
  },
  not_member: { ok: false, text: "You are no longer on this team." },
  not_ready: { ok: false, text: "OneDrive is not set up on this dashboard yet." },
  refused: { ok: false, text: "Microsoft did not finish signing you in. Try again." },
  unreachable: { ok: false, text: "Microsoft could not be reached. Try again in a minute." },
};

/**
 * OneDrive, both ways. Each person connects their own OneDrive once with their Microsoft
 * account; footage in the folders they pick comes into the Library, and automations can
 * send finished clips back.
 */
export function OneDriveCard() {
  const team = useActiveTeam();
  const drive = useQuery(api.oneDrive.forTeam, { organizationId: team.id });
  const startLink = useMutation(api.oneDrive.startLink);
  const disconnect = useMutation(api.oneDrive.disconnect);
  const setAutoImport = useMutation(api.oneDrive.setAutoImport);
  const [busy, setBusy] = useState<string | null>(null);

  // Coming back from Microsoft: say how it went once, then tidy the address.
  useEffect(() => {
    const url = new URL(window.location.href);
    const result = url.searchParams.get("onedrive");
    if (!result) return;
    const said = ONEDRIVE_RESULTS[result] ?? ONEDRIVE_RESULTS.refused;
    if (said.ok) toast.success(said.text);
    else toast.error(said.text);
    url.searchParams.delete("onedrive");
    window.history.replaceState(null, "", url.toString());
  }, []);

  if (drive === undefined) return <Skeleton className="h-40 rounded-xl" />;
  if (drive === null) return null;

  async function connect() {
    setBusy("connect");
    try {
      window.location.assign(await startLink({ organizationId: team.id }));
    } catch (caught) {
      toast.error(errorMessage(caught, "Microsoft could not be opened. Try again."));
      setBusy(null);
    }
  }

  async function run(key: string, work: () => Promise<unknown>, done?: string) {
    setBusy(key);
    try {
      await work();
      if (done) toast.success(done);
    } catch (caught) {
      toast.error(errorMessage(caught, "That did not work. Try again."));
    } finally {
      setBusy(null);
    }
  }

  if (!drive.ready) {
    return (
      <SettingsSection data-onedrive-card>
        <p className="text-muted-foreground text-sm">
          OneDrive is not set up on this dashboard yet. Whoever runs the dashboard sets up its
          Microsoft app once, then everyone on every team can connect their own OneDrive here.
        </p>
      </SettingsSection>
    );
  }

  const me = drive.me;

  return (
    <SettingsSection data-onedrive-card>
      <SettingsTabs
        label="OneDrive"
        tabs={filesTabs({
          connected: me !== null,
          needsSignIn: me?.needsReconnect === true,
          history: drive.imports.length > 0 || drive.sends.length > 0,
        })}
      >
        <TabsContent value="connection" className="flex flex-col gap-8">
          <section className="flex flex-col gap-3" aria-label="Your OneDrive">
            {me ? (
              <>
                <div className="flex items-center justify-between gap-3 text-sm">
                  <span className="min-w-0">
                    Connected as <span className="font-medium">{me.name}</span>
                    {me.email && <span className="text-muted-foreground"> · {me.email}</span>}
                  </span>
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={busy !== null}
                    onClick={() =>
                      run(
                        "disconnect",
                        () => disconnect({ organizationId: team.id }),
                        "Your OneDrive is disconnected",
                      )
                    }
                  >
                    Disconnect
                  </Button>
                </div>
                {me.needsReconnect && (
                  <div className="flex items-center justify-between gap-3 text-sm">
                    <span className="text-destructive">
                      Microsoft stopped accepting your sign-in, so nothing new comes in.
                    </span>
                    <Button size="sm" disabled={busy !== null} onClick={connect}>
                      Connect Again
                    </Button>
                  </div>
                )}
                <div className="flex items-start gap-3">
                  <Switch
                    id="onedrive-auto"
                    checked={me.autoImport}
                    disabled={busy !== null}
                    onCheckedChange={(checked) =>
                      run("auto", () =>
                        setAutoImport({ organizationId: team.id, autoImport: checked }),
                      )
                    }
                  />
                  <div className="flex flex-col gap-1">
                    <Label htmlFor="onedrive-auto">Bring In New Files by Themselves</Label>
                    <p className="text-muted-foreground text-sm">
                      When a video, sound or picture is added to a folder you watch, it goes to the
                      Library and starts any automation set to run on an upload. Documents and other
                      files stay in OneDrive.
                    </p>
                  </div>
                </div>
              </>
            ) : (
              <>
                <p className="text-muted-foreground text-sm">
                  Connect your OneDrive, then tick the folders to bring in. Their footage comes into
                  the Library, now and whenever more is added, and automations can send finished
                  clips back to OneDrive.
                </p>
                <div>
                  <Button size="sm" disabled={busy !== null} onClick={connect}>
                    {busy === "connect" ? "Opening Microsoft" : "Connect OneDrive"}
                  </Button>
                </div>
              </>
            )}
            {drive.others.length > 0 && (
              <p className="text-muted-foreground text-sm">
                Also connected on this team:{" "}
                {drive.others
                  .map((one) => (one.memberName ? `${one.memberName} (${one.name})` : one.name))
                  .join(", ")}
                .
              </p>
            )}
          </section>
        </TabsContent>
        <TabsContent value="folders" className="flex flex-col gap-8">
          {me && <OneDriveFolders watched={me.folders} />}
          {drive.imports.length > 0 && <OneDriveImports imports={drive.imports} />}
          {drive.sends.length > 0 && <OneDriveSends sends={drive.sends} />}
        </TabsContent>
      </SettingsTabs>
    </SettingsSection>
  );
}
