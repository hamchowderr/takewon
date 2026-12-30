"use client";

import { api } from "@convex/_generated/api";
import { ONEDRIVE_SCOPES } from "@convex/lib/microsoftScopes";
import { useAction, useMutation, useQuery } from "convex/react";
import { useCallback } from "react";

import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { TabsContent } from "@/components/ui/tabs";
import { linkAccount } from "@/lib/link-account";
import { useActiveTeam } from "@/lib/team-context";
import { type SignInResults, useSignInResult } from "@/lib/use-sign-in-result";

import { OneDriveFolders, OneDriveImports, OneDriveSends } from "./onedrive-folders";
import { filesTabs } from "./files-tabs";
import { SettingsSection, SettingsTabs } from "./settings-shell";
import { useCardActions } from "./use-card-actions";
import { AlsoConnected, ConnectedAs, SignInLost, SwitchRow } from "./connection-parts";

/** What the OneDrive page says when Microsoft sends someone back, by the result in the address. */
const ONEDRIVE_RESULTS: SignInResults = {
  connected: { ok: true, text: "Your OneDrive is connected." },
  missing_access: {
    ok: false,
    text: "OneDrive needs reading and writing your files allowed on Microsoft's page. Try again.",
  },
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
  const drive = useQuery(api.integrations.oneDrive.forTeam, { organizationId: team.id });
  const attach = useAction(api.integrations.oneDrive.attach);
  const disconnect = useMutation(api.integrations.oneDrive.disconnect);
  const setAutoImport = useMutation(api.integrations.oneDrive.setAutoImport);
  const { busy, run, openSignIn } = useCardActions();

  const attachHere = useCallback(() => attach({ organizationId: team.id }), [attach, team.id]);
  useSignInResult("onedrive", ONEDRIVE_RESULTS, attachHere);

  if (drive === undefined) return <Skeleton className="h-40 rounded-xl" />;
  if (drive === null) return null;

  function connect() {
    return openSignIn(
      "connect",
      () =>
        linkAccount("microsoft", "/settings/integrations/onedrive", "onedrive", ONEDRIVE_SCOPES),
      "Microsoft could not be opened. Try again.",
    );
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
                <ConnectedAs
                  name={me.name}
                  email={me.email}
                  disabled={busy !== null}
                  onDisconnect={() =>
                    run(
                      "disconnect",
                      () => disconnect({ organizationId: team.id }),
                      "Your OneDrive is disconnected",
                    )
                  }
                />
                {me.needsReconnect && (
                  <SignInLost service="Microsoft" disabled={busy !== null} onConnect={connect} />
                )}
                <SwitchRow
                  id="onedrive-auto"
                  label="Bring In New Files by Themselves"
                  checked={me.autoImport}
                  disabled={busy !== null}
                  onChange={(checked) =>
                    run("auto", () =>
                      setAutoImport({ organizationId: team.id, autoImport: checked }),
                    )
                  }
                >
                  When a video, sound or picture is added to a folder you watch, it goes to the
                  Library and starts any automation set to run on an upload. Documents and other
                  files stay in OneDrive.
                </SwitchRow>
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
            <AlsoConnected others={drive.others} account={(one) => one.name} />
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
