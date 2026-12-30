"use client";

import { api } from "@convex/_generated/api";
import { GOOGLE_DRIVE_SCOPES } from "@convex/lib/googleDrive";
import type { Id } from "@convex/_generated/dataModel";
import { useAction, useMutation, useQuery } from "convex/react";
import { useCallback, useMemo, useState } from "react";

import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { TabsContent } from "@/components/ui/tabs";
import { useActiveTeam } from "@/lib/team-context";
import { linkAccount } from "@/lib/link-account";
import { type SignInResults, useSignInResult } from "@/lib/use-sign-in-result";

import { filesTabs } from "./files-tabs";
import { ImportList, SendList } from "./cloud-activity";
import { CloudFolderPicker, type FolderRow } from "./cloud-folders";
import { SettingsSection, SettingsTabs } from "./settings-shell";
import { useCardActions } from "./use-card-actions";
import { AlsoConnected, ConnectedAs, SignInLost, SwitchRow } from "./connection-parts";

/** What Settings says when Google sends someone back, by the result in the address. */
const GOOGLE_DRIVE_RESULTS: SignInResults = {
  connected: { ok: true, text: "Your Google Drive is connected. Tick the folders to bring in." },
  missing_access: {
    ok: false,
    text: "Google Drive needs both boxes ticked on Google's page to read and send files. Try again.",
  },
  taken: { ok: false, text: "That Google account's Drive is already connected to another team." },
  taken_here: {
    ok: false,
    text: "Someone else on the team has already connected that Google Drive.",
  },
  not_member: { ok: false, text: "You are no longer on this team." },
  not_ready: { ok: false, text: "Google Drive is not set up on this dashboard yet." },
  refused: { ok: false, text: "Google did not finish signing you in. Try again." },
  unreachable: { ok: false, text: "Google could not be reached. Try again in a minute." },
};

type DriveSendRow = {
  _id: Id<"googleDriveSends">;
  name: string;
  automationName: string;
  size: number;
  offset: number;
  status: "sending" | "done" | "failed";
  error: string | null;
};

/**
 * Google Drive, both ways. Each person connects their own Drive once; the dashboard lists
 * the folders with media. Ticked folders come into the Library, now and from then on, and
 * automations can send finished clips back to a takewon folder in that Drive.
 */
export function GoogleDriveCard() {
  const team = useActiveTeam();
  const drive = useQuery(api.integrations.googleDrive.forTeam, { organizationId: team.id });
  const sends = useQuery(api.integrations.googleDriveSend.recent, { organizationId: team.id });
  const attach = useAction(api.integrations.googleDrive.attach);
  const disconnect = useMutation(api.integrations.googleDrive.disconnect);
  const setAutoImport = useMutation(api.integrations.googleDrive.setAutoImport);
  const sendAgain = useMutation(api.integrations.googleDriveSend.sendAgain);
  const { busy, run, openSignIn } = useCardActions();

  const attachHere = useCallback(() => attach({ organizationId: team.id }), [attach, team.id]);
  useSignInResult("drive", GOOGLE_DRIVE_RESULTS, attachHere);

  if (drive === undefined) return <Skeleton className="h-40 rounded-xl" />;
  if (drive === null) return null;

  function connect() {
    return openSignIn(
      "connect",
      () =>
        linkAccount(
          "google-workspace",
          "/settings/integrations/google-drive",
          "drive",
          GOOGLE_DRIVE_SCOPES,
        ),
      "Google could not be opened. Try again.",
    );
  }

  if (!drive.ready) {
    return (
      <SettingsSection data-google-drive-card>
        <p className="text-muted-foreground text-sm">
          Google Drive is not set up on this dashboard yet. Whoever runs the dashboard sets up its
          Google sign-in once, then everyone on every team can connect their own Drive here.
        </p>
      </SettingsSection>
    );
  }

  const me = drive.me;
  const sent: DriveSendRow[] = sends ?? [];

  return (
    <SettingsSection data-google-drive-card>
      <SettingsTabs
        label="Google Drive"
        tabs={filesTabs({
          connected: me !== null,
          needsSignIn: me?.signInLost === true,
          history: drive.imports.length > 0 || sent.length > 0,
        })}
      >
        <TabsContent value="connection" className="flex flex-col gap-8">
          <section className="flex flex-col gap-3" aria-label="Your Google Drive">
            {me ? (
              <>
                <ConnectedAs
                  name={me.googleName}
                  email={me.googleEmail}
                  disabled={busy !== null}
                  onDisconnect={() =>
                    run(
                      "disconnect",
                      () => disconnect({ organizationId: team.id }),
                      "Your Google Drive is disconnected",
                    )
                  }
                />
                {me.signInLost && (
                  <SignInLost service="Google" disabled={busy !== null} onConnect={connect} />
                )}
                <SwitchRow
                  id="google-drive-auto"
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
                  Library within a few minutes and starts any automation set to run on an upload.
                  Docs, Sheets and other files stay in Drive.
                </SwitchRow>
              </>
            ) : (
              <>
                <p className="text-muted-foreground text-sm">
                  Connect your Google Drive, then tick the folders to bring in. Their footage comes
                  into the Library, now and whenever more is added, and automations can send
                  finished clips back to Drive.
                </p>
                <div>
                  <Button size="sm" disabled={busy !== null} onClick={connect}>
                    {busy === "connect" ? "Opening Google" : "Connect Google Drive"}
                  </Button>
                </div>
              </>
            )}
            <AlsoConnected others={drive.others} account={(one) => one.googleName} />
          </section>
        </TabsContent>
        <TabsContent value="folders" className="flex flex-col gap-8">
          {me && <DriveFolders watched={me.folders} lastScan={me.lastScan} />}

          {drive.imports.length > 0 && (
            <ImportList service="Google Drive" imports={drive.imports} />
          )}

          {sent.length > 0 && (
            <SendList
              service="Google Drive"
              sends={sent.map((one) => ({ ...one, detail: one.automationName }))}
              sendAgain={(sendId) => sendAgain({ sendId })}
            />
          )}
        </TabsContent>
      </SettingsTabs>
    </SettingsSection>
  );
}

type WatchedDriveFolder = { _id: Id<"googleDriveFolders">; folderId: string; name: string };

type ScannedDriveFolder = { folderId: string; name: string; files: number; fresh: number };
type LastScan = { folders: ScannedDriveFolder[]; partial: boolean } | null;

function driveRow(one: {
  folderId: string;
  name: string;
  files: number | null;
  fresh: number;
}): FolderRow {
  return { ...one, key: one.folderId, id: one.folderId, label: one.name, watched: false };
}

/** The folders in the person's Drive with media, to tick and bring in. */
function DriveFolders({
  watched,
  lastScan,
}: {
  watched: WatchedDriveFolder[];
  lastScan: LastScan;
}) {
  const scan = useAction(api.integrations.googleDrive.scan);
  const pullIn = useAction(api.integrations.googleDrive.pullIn);
  const removeFolder = useMutation(api.integrations.googleDrive.removeFolder);
  const keyed = useMemo(() => watched.map((one) => ({ ...one, key: one.folderId })), [watched]);
  const watchedRow = useCallback(
    (one: WatchedDriveFolder): FolderRow => ({
      ...driveRow({ folderId: one.folderId, name: one.name, files: null, fresh: 0 }),
      watched: true,
    }),
    [],
  );
  // The last scan shows straight away while the Drive is read again.
  const [initial] = useState(() =>
    lastScan ? { partial: lastScan.partial, folders: lastScan.folders.map(driveRow) } : null,
  );
  return (
    <CloudFolderPicker
      service="Google Drive"
      note="Shared drives you can open are included."
      idPrefix="google-drive-folder"
      initial={initial}
      checkingNote="Checking Drive for changes"
      watched={keyed}
      watchedRow={watchedRow}
      scan={async (organizationId) => {
        const result = await scan({ organizationId });
        return { partial: result.partial, folders: result.folders.map(driveRow) };
      }}
      pullIn={(organizationId, folderIds) => pullIn({ organizationId, folderIds })}
      remove={(folderId) => removeFolder({ folderId })}
    />
  );
}
