"use client";

import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import { useAction, useMutation, useQuery } from "convex/react";
import { Folder, Search } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { TabsContent } from "@/components/ui/tabs";
import { errorMessage } from "@/lib/catalog";
import { useActiveTeam } from "@/lib/team-context";

import { filesTabs } from "./files-tabs";
import { SettingsSection, SettingsTabs } from "./settings-shell";

/** What Settings says when Google sends someone back, by the result in the address. */
export const GOOGLE_DRIVE_RESULTS: Record<string, { ok: boolean; text: string }> = {
  connected: { ok: true, text: "Your Google Drive is connected. Tick the folders to bring in." },
  cancelled: { ok: false, text: "Nothing changed: Google was closed before it finished." },
  expired: { ok: false, text: "That took too long. Press the button again." },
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

const IMPORT_TEXT = {
  importing: "Coming In",
  done: "In the Library",
  failed: "Did Not Come In",
  duplicate: "Already in the Library",
} as const;

function plural(count: number, word: string) {
  return `${count.toLocaleString()} ${word}${count === 1 ? "" : "s"}`;
}

type DriveImportRow = {
  _id: Id<"googleDriveImports">;
  name: string;
  status: keyof typeof IMPORT_TEXT;
  error: string | null;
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
  const drive = useQuery(api.googleDrive.forTeam, { organizationId: team.id });
  const sends = useQuery(api.googleDriveSend.recent, { organizationId: team.id });
  const startLink = useMutation(api.googleDrive.startLink);
  const disconnect = useMutation(api.googleDrive.disconnect);
  const setAutoImport = useMutation(api.googleDrive.setAutoImport);
  const sendAgain = useMutation(api.googleDriveSend.sendAgain);
  const [busy, setBusy] = useState<string | null>(null);

  // Coming back from Google: say how it went once, then tidy the address.
  useEffect(() => {
    const url = new URL(window.location.href);
    const result = url.searchParams.get("drive");
    if (!result) return;
    const said = GOOGLE_DRIVE_RESULTS[result] ?? GOOGLE_DRIVE_RESULTS.refused;
    if (said.ok) toast.success(said.text);
    else toast.error(said.text);
    url.searchParams.delete("drive");
    window.history.replaceState(null, "", url.toString());
  }, []);

  if (drive === undefined) return <Skeleton className="h-40 rounded-xl" />;
  if (drive === null) return null;

  async function connect() {
    setBusy("connect");
    try {
      window.location.assign(await startLink({ organizationId: team.id }));
    } catch (caught) {
      toast.error(errorMessage(caught, "Google could not be opened. Try again."));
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
                <div className="flex items-center justify-between gap-3 text-sm">
                  <span className="min-w-0 truncate">
                    Connected as <span className="font-medium">{me.googleName}</span>
                    {me.googleEmail && (
                      <span className="text-muted-foreground"> · {me.googleEmail}</span>
                    )}
                  </span>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="shrink-0"
                    disabled={busy !== null}
                    onClick={() =>
                      run(
                        "disconnect",
                        () => disconnect({ organizationId: team.id }),
                        "Your Google Drive is disconnected",
                      )
                    }
                  >
                    Disconnect
                  </Button>
                </div>
                {me.signInLost && (
                  <div className="flex items-center justify-between gap-3 text-sm">
                    <span className="text-destructive">
                      Google stopped accepting your sign-in, so nothing new comes in.
                    </span>
                    <Button
                      size="sm"
                      className="shrink-0"
                      disabled={busy !== null}
                      onClick={connect}
                    >
                      Connect Again
                    </Button>
                  </div>
                )}
                <div className="flex items-start gap-3">
                  <Switch
                    id="google-drive-auto"
                    checked={me.autoImport}
                    disabled={busy !== null}
                    onCheckedChange={(checked) =>
                      run("auto", () =>
                        setAutoImport({ organizationId: team.id, autoImport: checked }),
                      )
                    }
                  />
                  <div className="flex flex-col gap-1">
                    <Label htmlFor="google-drive-auto">Bring In New Files by Themselves</Label>
                    <p className="text-muted-foreground text-sm">
                      When a video, sound or picture is added to a folder you watch, it goes to the
                      Library within a few minutes and starts any automation set to run on an
                      upload. Docs, Sheets and other files stay in Drive.
                    </p>
                  </div>
                </div>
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
            {drive.others.length > 0 && (
              <p className="text-muted-foreground text-sm">
                Also connected on this team:{" "}
                {drive.others
                  .map((one) =>
                    one.memberName ? `${one.memberName} (${one.googleName})` : one.googleName,
                  )
                  .join(", ")}
                .
              </p>
            )}
          </section>
        </TabsContent>
        <TabsContent value="folders" className="flex flex-col gap-8">
          {me && <DriveFolders watched={me.folders} lastScan={me.lastScan} />}

          {drive.imports.length > 0 && (
            <section className="flex flex-col gap-3" aria-label="Brought in from Google Drive">
              <p className="text-sm font-medium">Brought In From Google Drive</p>
              <ul className="flex flex-col gap-2 text-sm">
                {drive.imports.map((one: DriveImportRow) => (
                  <li key={one._id} className="flex flex-col gap-0.5">
                    <span className="flex items-center justify-between gap-3">
                      <span className="min-w-0 truncate font-medium">{one.name}</span>
                      <span
                        className={
                          one.status === "failed"
                            ? "text-destructive shrink-0"
                            : "text-muted-foreground shrink-0"
                        }
                      >
                        {one.status === "done" ? (
                          <Link href="/library" className="underline-offset-4 hover:underline">
                            {IMPORT_TEXT.done}
                          </Link>
                        ) : (
                          IMPORT_TEXT[one.status]
                        )}
                      </span>
                    </span>
                    {one.status === "failed" && one.error && (
                      <span className="text-muted-foreground">{one.error}</span>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          )}

          {sent.length > 0 && (
            <section className="flex flex-col gap-3" aria-label="Sent to Google Drive">
              <p className="text-sm font-medium">Sent to Google Drive</p>
              <ul className="flex flex-col gap-2 text-sm">
                {sent.map((one) => (
                  <li key={one._id} className="flex flex-col gap-0.5">
                    <span className="flex items-center justify-between gap-3">
                      <span className="min-w-0 truncate">
                        <span className="font-medium">{one.name}</span>
                        <span className="text-muted-foreground"> · {one.automationName}</span>
                      </span>
                      {one.status === "failed" ? (
                        <Button
                          size="sm"
                          variant="ghost"
                          className="shrink-0"
                          disabled={busy !== null}
                          onClick={() =>
                            run(`send-${one._id}`, () => sendAgain({ sendId: one._id }))
                          }
                        >
                          Send Again
                        </Button>
                      ) : (
                        <span className="text-muted-foreground shrink-0 tabular-nums">
                          {one.status === "done"
                            ? "Sent"
                            : one.size > 0
                              ? `Sending ${Math.floor((one.offset / one.size) * 100)}%`
                              : "Sending"}
                        </span>
                      )}
                    </span>
                    {one.status === "failed" && one.error && (
                      <span className="text-muted-foreground">{one.error}</span>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          )}
        </TabsContent>
      </SettingsTabs>
    </SettingsSection>
  );
}

type DriveFolder = {
  folderId: string;
  name: string;
  files: number | null;
  fresh: number;
  watched: boolean;
};

type WatchedDriveFolder = { _id: Id<"googleDriveFolders">; folderId: string; name: string };

type ScannedDriveFolder = { folderId: string; name: string; files: number; fresh: number };
type LastScan = { folders: ScannedDriveFolder[]; partial: boolean } | null;

/**
 * Every folder in the person's Drive that holds videos, sounds or pictures, with tick
 * boxes. One press watches the ticked folders, brings in what is in them, and stops
 * watching the ones unticked.
 */
function DriveFolders({
  watched,
  lastScan,
}: {
  watched: WatchedDriveFolder[];
  lastScan: LastScan;
}) {
  const team = useActiveTeam();
  const scan = useAction(api.googleDrive.scan);
  const pullIn = useAction(api.googleDrive.pullIn);
  const removeFolder = useMutation(api.googleDrive.removeFolder);
  // The last scan shows straight away while the Drive is read again.
  const [found, setFound] = useState<{ folders: DriveFolder[]; partial: boolean } | null>(() =>
    lastScan
      ? {
          partial: lastScan.partial,
          folders: lastScan.folders.map((one) => ({ ...one, watched: false })),
        }
      : null,
  );
  // The scan round that last finished; a newer round means Drive is being read.
  const [finishedRound, setFinishedRound] = useState(-1);
  const [failed, setFailed] = useState(false);
  const [changed, setChanged] = useState<Map<string, boolean>>(new Map());
  const [search, setSearch] = useState("");
  const [busy, setBusy] = useState(false);
  const [round, setRound] = useState(0);

  useEffect(() => {
    let current = true;
    scan({ organizationId: team.id })
      .then((result) => {
        if (!current) return;
        setFailed(false);
        setFound(result);
      })
      .catch((caught) => {
        if (!current) return;
        setFailed(true);
        toast.error(errorMessage(caught, "Google Drive could not be read. Try again."));
      })
      .finally(() => {
        if (current) setFinishedRound(round);
      });
    return () => {
      current = false;
    };
  }, [scan, team.id, round]);

  const refreshing = finishedRound !== round;
  const watchedIds = useMemo(() => new Set(watched.map((one) => one.folderId)), [watched]);
  const isPicked = (folderId: string) => changed.get(folderId) ?? watchedIds.has(folderId);

  const rows = useMemo(() => {
    const list: DriveFolder[] = (found?.folders ?? []).map((one) => ({
      ...one,
      watched: watchedIds.has(one.folderId),
    }));
    const listed = new Set(list.map((one) => one.folderId));
    // Watched folders with no media right in them still show, so they can be unticked.
    for (const one of watched) {
      if (listed.has(one.folderId)) continue;
      list.push({ folderId: one.folderId, name: one.name, files: null, fresh: 0, watched: true });
    }
    return list;
  }, [found, watched, watchedIds]);

  const words = search.trim().toLowerCase();
  const shown = rows.filter((one) => !words || one.name.toLowerCase().includes(words));
  const toAdd = rows.filter((one) => isPicked(one.folderId) && !watchedIds.has(one.folderId));
  const toRemove = watched.filter((one) => !isPicked(one.folderId));

  function flip(folderId: string, on: boolean) {
    setChanged((before) => new Map(before).set(folderId, on));
  }

  async function apply() {
    setBusy(true);
    try {
      for (const one of toRemove) await removeFolder({ folderId: one._id });
      let started = 0;
      let more = false;
      for (let i = 0; i < toAdd.length; i += 50) {
        const outcome = await pullIn({
          organizationId: team.id,
          folderIds: toAdd.slice(i, i + 50).map((one) => one.folderId),
        });
        started += outcome.started;
        more ||= outcome.more;
      }
      const said: string[] = [];
      if (toAdd.length > 0) {
        said.push(
          started > 0
            ? `${plural(started, "file")} on the way to the Library`
            : `Watching ${plural(toAdd.length, "folder")}`,
        );
      }
      if (toRemove.length > 0) said.push(`stopped watching ${plural(toRemove.length, "folder")}`);
      const text = said.join(", ");
      toast.success(text.charAt(0).toUpperCase() + text.slice(1));
      if (more) toast.message("More files are waiting. Press Bring In again for the rest.");
      setChanged(new Map());
      setRound((n) => n + 1);
    } catch (caught) {
      toast.error(errorMessage(caught, "Those folders could not be brought in."));
    } finally {
      setBusy(false);
    }
  }

  const label =
    toAdd.length > 0
      ? `Bring In ${plural(toAdd.length, "Folder")}`
      : toRemove.length > 0
        ? `Stop Watching ${plural(toRemove.length, "Folder")}`
        : "Bring In";

  return (
    <section className="flex flex-col gap-3" aria-label="Folders With Media">
      <div className="flex flex-col gap-0.5">
        <p className="text-sm font-medium">Folders With Videos, Sounds or Pictures</p>
        <p className="text-muted-foreground text-sm">
          Tick the folders to bring in. What is in them now comes into the Library, and anything
          added later comes in by itself. Shared drives you can open are included.
        </p>
      </div>

      {found === null && !failed && (
        <div className="flex flex-col gap-2" aria-label="Reading your Google Drive">
          <p className="text-muted-foreground text-sm">Reading your Google Drive</p>
          <Skeleton className="h-8 rounded-lg" />
          <Skeleton className="h-8 rounded-lg" />
          <Skeleton className="h-8 rounded-lg" />
        </div>
      )}

      {failed && found === null && (
        <div>
          <Button size="sm" variant="outline" onClick={() => setRound((n) => n + 1)}>
            Try Again
          </Button>
        </div>
      )}

      {found !== null && rows.length === 0 && (
        <p className="text-muted-foreground text-sm">
          No videos, sounds or pictures in your Google Drive yet. Once some are there, open this
          page again and they show up here.
        </p>
      )}

      {rows.length > 0 && (
        <>
          {rows.length > 8 && (
            <div className="relative">
              <Search className="text-muted-foreground pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2" />
              <Input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search folders"
                aria-label="Search Folders"
                className="pl-8"
              />
            </div>
          )}
          {shown.length === 0 ? (
            <p className="text-muted-foreground text-sm">No folders match.</p>
          ) : (
            <ul className="flex max-h-96 flex-col gap-1 overflow-y-auto text-sm">
              {shown.map((one) => {
                const id = `google-drive-folder-${one.folderId}`;
                return (
                  <li
                    key={one.folderId}
                    className="hover:bg-muted/50 flex items-center gap-3 rounded-lg px-2 py-1.5"
                  >
                    <Checkbox
                      id={id}
                      checked={isPicked(one.folderId)}
                      disabled={busy}
                      onCheckedChange={(on) => flip(one.folderId, on === true)}
                      aria-label={`Bring in ${one.name}`}
                    />
                    <label
                      htmlFor={id}
                      className="flex min-w-0 flex-1 cursor-pointer items-center gap-2"
                    >
                      <Folder className="text-muted-foreground size-4 shrink-0" />
                      <span className="truncate font-medium">{one.name}</span>
                    </label>
                    <span className="text-muted-foreground shrink-0 text-xs tabular-nums">
                      {one.watched
                        ? "Watching"
                        : one.files === null
                          ? ""
                          : one.fresh === one.files
                            ? plural(one.files, "file")
                            : one.fresh === 0
                              ? "All in the Library"
                              : `${one.fresh.toLocaleString()} new of ${one.files.toLocaleString()}`}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
          {found?.partial && (
            <p className="text-muted-foreground text-sm">
              Your Google Drive is very big, so only the first part was read. Search for a folder by
              name if it is not listed.
            </p>
          )}
          <div className="flex items-center justify-between gap-3">
            <span className="text-muted-foreground text-sm">
              {plural(rows.filter((one) => isPicked(one.folderId)).length, "folder")} ticked
              {refreshing && " · Checking Drive for changes"}
            </span>
            <Button
              size="sm"
              disabled={busy || (toAdd.length === 0 && toRemove.length === 0)}
              onClick={apply}
            >
              {busy ? "Bringing In" : label}
            </Button>
          </div>
        </>
      )}
    </section>
  );
}
