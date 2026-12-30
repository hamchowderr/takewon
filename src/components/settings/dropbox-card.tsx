"use client";

import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import { useAction, useMutation, useQuery } from "convex/react";
import { useCallback, useMemo } from "react";

import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { TabsContent } from "@/components/ui/tabs";
import { useActiveTeam } from "@/lib/team-context";
import { linkAccount } from "@/lib/link-account";
import { type SignInResults, useSignInResult } from "@/lib/use-sign-in-result";

import { filesTabs } from "./files-tabs";
import { ImportList, SendList } from "./cloud-activity";
import { CloudFolderPicker, type FolderRow, parentOf } from "./cloud-folders";
import { SettingsSection, SettingsTabs } from "./settings-shell";
import { useCardActions } from "./use-card-actions";
import { AlsoConnected, ConnectedAs, SignInLost, SwitchRow } from "./connection-parts";

/** What Settings says when Dropbox sends someone back, by the result in the address. */
const DROPBOX_RESULTS: SignInResults = {
  connected: { ok: true, text: "Your Dropbox is connected. Tick the folders to bring in." },
  taken: { ok: false, text: "That Dropbox is already connected to another team." },
  taken_here: {
    ok: false,
    text: "Someone else on the team has already connected that Dropbox.",
  },
  not_member: { ok: false, text: "You are no longer on this team." },
  not_ready: { ok: false, text: "Dropbox is not set up on this dashboard yet." },
  refused: { ok: false, text: "Dropbox did not finish signing you in. Try again." },
  unreachable: { ok: false, text: "Dropbox could not be reached. Try again in a minute." },
};

/**
 * Dropbox, both ways. Each person connects their own Dropbox once; the dashboard reads it
 * and lists the folders with media, their own or the team's. Ticked folders come into
 * the Library, now and from then on, and automations can send finished clips back.
 */
export function DropboxCard() {
  const team = useActiveTeam();
  const box = useQuery(api.integrations.dropbox.forTeam, { organizationId: team.id });
  const attach = useAction(api.integrations.dropbox.attach);
  const disconnect = useMutation(api.integrations.dropbox.disconnect);
  const setAutoImport = useMutation(api.integrations.dropbox.setAutoImport);
  const sendAgain = useMutation(api.integrations.dropbox.sendAgain);
  const { busy, run, openSignIn } = useCardActions();

  const attachHere = useCallback(() => attach({ organizationId: team.id }), [attach, team.id]);
  useSignInResult("dropbox", DROPBOX_RESULTS, attachHere);

  if (box === undefined) return <Skeleton className="h-40 rounded-xl" />;
  if (box === null) return null;

  function connect() {
    return openSignIn(
      "connect",
      () => linkAccount("dropbox", "/settings/integrations/dropbox", "dropbox"),
      "Dropbox could not be opened. Try again.",
    );
  }

  if (!box.ready) {
    return (
      <SettingsSection data-dropbox-card>
        <p className="text-muted-foreground text-sm">
          Dropbox is not set up on this dashboard yet. Whoever runs the dashboard sets up its
          Dropbox app once, then everyone on every team can connect their own Dropbox here.
        </p>
      </SettingsSection>
    );
  }

  const me = box.me;

  return (
    <SettingsSection data-dropbox-card>
      <SettingsTabs
        label="Dropbox"
        tabs={filesTabs({
          connected: me !== null,
          history: box.imports.length > 0 || box.sends.length > 0,
        })}
      >
        <TabsContent value="connection" className="flex flex-col gap-8">
          <section className="flex flex-col gap-3" aria-label="Your Dropbox">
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
                      "Your Dropbox is disconnected",
                    )
                  }
                />
                {me.needsReconnect && (
                  <SignInLost service="Dropbox" disabled={busy !== null} onConnect={connect} />
                )}
                <SwitchRow
                  id="dropbox-auto"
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
                  files stay in Dropbox.
                </SwitchRow>
              </>
            ) : (
              <>
                <p className="text-muted-foreground text-sm">
                  Connect your Dropbox, then tick the folders to bring in. Their footage comes into
                  the Library, now and whenever more is added, and automations can send finished
                  clips back to Dropbox.
                </p>
                <div>
                  <Button size="sm" disabled={busy !== null} onClick={connect}>
                    {busy === "connect" ? "Opening Dropbox" : "Connect Dropbox"}
                  </Button>
                </div>
              </>
            )}
            <AlsoConnected others={box.others} account={(one) => one.name} />
          </section>
        </TabsContent>
        <TabsContent value="folders" className="flex flex-col gap-8">
          {me && <MediaFolders watched={me.folders} teamSpace={me.teamSpace} />}

          {box.imports.length > 0 && (
            <ImportList
              service="Dropbox"
              imports={box.imports.map((one: DropboxImportRow) => ({
                ...one,
                where: parentOf(one.path),
              }))}
            />
          )}

          {box.sends.length > 0 && (
            <SendList
              service="Dropbox"
              sends={box.sends.map((one: DropboxSendRow) => ({
                ...one,
                detail: `${one.automationName} · ${one.dropboxPath ? parentOf(one.dropboxPath) : one.folder}`,
              }))}
              sendAgain={(sendId) => sendAgain({ sendId })}
            />
          )}
        </TabsContent>
      </SettingsTabs>
    </SettingsSection>
  );
}

type WatchedFolder = { _id: Id<"dropboxFolders">; path: string; recursive: boolean };

/** How a watched folder reads in the list: the very top is all of Dropbox. */
export function folderLabel(path: string): string {
  return path === "/" || path === "" ? "All of Dropbox" : path;
}

function dropboxRow(one: {
  path: string;
  name: string;
  files: number | null;
  fresh: number;
  watched: boolean;
}): FolderRow {
  return { ...one, key: one.path.toLowerCase(), id: one.path, label: folderLabel(one.path) };
}

/** The folders in the person's Dropbox with media, to tick and bring in. */
function MediaFolders({ watched, teamSpace }: { watched: WatchedFolder[]; teamSpace: boolean }) {
  const scan = useAction(api.integrations.dropbox.scan);
  const pullIn = useAction(api.integrations.dropbox.pullIn);
  const removeFolder = useMutation(api.integrations.dropbox.removeFolder);
  const keyed = useMemo(
    () => watched.map((one) => ({ ...one, key: one.path.toLowerCase() })),
    [watched],
  );
  const watchedRow = useCallback(
    (one: WatchedFolder) =>
      dropboxRow({
        path: one.path,
        name: one.path === "/" ? "All of Dropbox" : one.path.slice(one.path.lastIndexOf("/") + 1),
        files: null,
        fresh: 0,
        watched: true,
      }),
    [],
  );
  return (
    <CloudFolderPicker
      service="Dropbox"
      note={teamSpace ? "Team folders are included." : ""}
      idPrefix="dropbox-folder"
      watched={keyed}
      watchedRow={watchedRow}
      scan={async (organizationId) => {
        const result = await scan({ organizationId });
        return { partial: result.partial, folders: result.folders.map(dropboxRow) };
      }}
      pullIn={(organizationId, paths) => pullIn({ organizationId, paths })}
      remove={(folderId) => removeFolder({ folderId })}
    />
  );
}

type DropboxImportRow = {
  _id: Id<"dropboxImports">;
  name: string;
  path: string;
  status: "importing" | "done" | "failed" | "duplicate";
  error: string | null;
};

type DropboxSendRow = {
  _id: Id<"dropboxSends">;
  name: string;
  automationName: string;
  folder: string;
  dropboxPath: string | null;
  size: number;
  offset: number;
  status: "sending" | "done" | "failed";
  error: string | null;
};
