"use client";

import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import { useAction, useMutation, useQuery } from "convex/react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { TabsContent } from "@/components/ui/tabs";
import { Switch } from "@/components/ui/switch";
import { errorMessage } from "@/lib/catalog";
import { useActiveTeam } from "@/lib/team-context";

import { filesTabs } from "./files-tabs";
import { ImportList, SendList } from "./cloud-activity";
import { CloudFolderPicker, type FolderRow, parentOf } from "./cloud-folders";
import { SettingsSection, SettingsTabs } from "./settings-shell";

/** What Settings says when Dropbox sends someone back, by the result in the address. */
const DROPBOX_RESULTS: Record<string, { ok: boolean; text: string }> = {
  connected: { ok: true, text: "Your Dropbox is connected. Tick the folders to bring in." },
  cancelled: { ok: false, text: "Nothing changed: Dropbox was closed before it finished." },
  expired: { ok: false, text: "That took too long. Press the button again." },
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
  const box = useQuery(api.dropbox.forTeam, { organizationId: team.id });
  const startLink = useMutation(api.dropbox.startLink);
  const disconnect = useMutation(api.dropbox.disconnect);
  const setAutoImport = useMutation(api.dropbox.setAutoImport);
  const sendAgain = useMutation(api.dropbox.sendAgain);
  const [busy, setBusy] = useState<string | null>(null);

  // Coming back from Dropbox: say how it went once, then tidy the address.
  useEffect(() => {
    const url = new URL(window.location.href);
    const result = url.searchParams.get("dropbox");
    if (!result) return;
    const said = DROPBOX_RESULTS[result] ?? DROPBOX_RESULTS.refused;
    if (said.ok) toast.success(said.text);
    else toast.error(said.text);
    url.searchParams.delete("dropbox");
    window.history.replaceState(null, "", url.toString());
  }, []);

  if (box === undefined) return <Skeleton className="h-40 rounded-xl" />;
  if (box === null) return null;

  async function connect() {
    setBusy("connect");
    try {
      window.location.assign(await startLink({ organizationId: team.id }));
    } catch (caught) {
      toast.error(errorMessage(caught, "Dropbox could not be opened. Try again."));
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
                <div className="flex items-center justify-between gap-3 text-sm">
                  <span>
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
                        "Your Dropbox is disconnected",
                      )
                    }
                  >
                    Disconnect
                  </Button>
                </div>
                {me.needsReconnect && (
                  <div className="flex items-center justify-between gap-3 text-sm">
                    <span className="text-destructive">
                      Dropbox stopped accepting your sign-in, so nothing new comes in.
                    </span>
                    <Button size="sm" disabled={busy !== null} onClick={connect}>
                      Connect Again
                    </Button>
                  </div>
                )}
                <div className="flex items-start gap-3">
                  <Switch
                    id="dropbox-auto"
                    checked={me.autoImport}
                    disabled={busy !== null}
                    onCheckedChange={(checked) =>
                      run("auto", () =>
                        setAutoImport({ organizationId: team.id, autoImport: checked }),
                      )
                    }
                  />
                  <div className="flex flex-col gap-1">
                    <Label htmlFor="dropbox-auto">Bring In New Files by Themselves</Label>
                    <p className="text-muted-foreground text-sm">
                      When a video, sound or picture is added to a folder you watch, it goes to the
                      Library and starts any automation set to run on an upload. Documents and other
                      files stay in Dropbox.
                    </p>
                  </div>
                </div>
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
            {box.others.length > 0 && (
              <p className="text-muted-foreground text-sm">
                Also connected on this team:{" "}
                {box.others
                  .map((one) => (one.memberName ? `${one.memberName} (${one.name})` : one.name))
                  .join(", ")}
                .
              </p>
            )}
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
  const scan = useAction(api.dropbox.scan);
  const pullIn = useAction(api.dropbox.pullIn);
  const removeFolder = useMutation(api.dropbox.removeFolder);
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
