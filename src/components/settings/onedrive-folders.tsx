"use client";

import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import { useAction, useMutation } from "convex/react";
import { Folder, Search } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { errorMessage } from "@/lib/catalog";
import { useActiveTeam } from "@/lib/team-context";

type MediaFolder = {
  folderId: string;
  path: string;
  name: string;
  files: number | null;
  fresh: number;
  watched: boolean;
};

export type WatchedOneDriveFolder = {
  _id: Id<"oneDriveFolders">;
  folderId: string;
  path: string;
};

export type OneDriveImportRow = {
  _id: Id<"oneDriveImports">;
  name: string;
  path: string;
  status: "importing" | "done" | "failed" | "duplicate";
  error: string | null;
};

export type OneDriveSendRow = {
  _id: Id<"oneDriveSends">;
  name: string;
  automationName: string;
  folder: string;
  oneDrivePath: string | null;
  webUrl: string | null;
  size: number;
  offset: number;
  status: "sending" | "done" | "failed";
  error: string | null;
};

const IMPORT_TEXT = {
  importing: "Coming in",
  done: "In the Library",
  failed: "Did not come in",
  duplicate: "Already in the Library",
} as const;

function plural(count: number, word: string) {
  return `${count.toLocaleString()} ${word}${count === 1 ? "" : "s"}`;
}

/** "/Raw footage/Day 1/clip.mp4" gives "/Raw footage/Day 1". */
function parentOf(path: string): string {
  const cut = path.lastIndexOf("/");
  return cut > 0 ? path.slice(0, cut) : "/";
}

/**
 * Every folder in the person's OneDrive that holds videos, sounds or pictures, read in
 * one go, with tick boxes. One press watches the ticked folders, brings in what is in
 * them, and stops watching the ones unticked.
 */
export function OneDriveFolders({ watched }: { watched: WatchedOneDriveFolder[] }) {
  const team = useActiveTeam();
  const scan = useAction(api.oneDriveFiles.scan);
  const pullIn = useAction(api.oneDriveFiles.pullIn);
  const removeFolder = useMutation(api.oneDriveFiles.removeFolder);
  const [found, setFound] = useState<{ folders: MediaFolder[]; partial: boolean } | null>(null);
  const [failed, setFailed] = useState(false);
  // Only what the person changed; anything else is ticked when it is watched now.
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
        toast.error(errorMessage(caught, "OneDrive could not be read. Try again."));
      });
    return () => {
      current = false;
    };
  }, [scan, team.id, round]);

  const watchedIds = useMemo(() => new Set(watched.map((one) => one.folderId)), [watched]);
  const isPicked = (folderId: string) => changed.get(folderId) ?? watchedIds.has(folderId);

  const rows = useMemo(() => {
    const list: MediaFolder[] = (found?.folders ?? []).map((one) => ({ ...one }));
    const listed = new Set(list.map((one) => one.folderId));
    // Watched folders with no media in them now still show, so they can be unticked.
    for (const one of watched) {
      if (listed.has(one.folderId)) continue;
      list.push({
        folderId: one.folderId,
        path: one.path,
        name: one.path === "/" ? "OneDrive" : one.path.slice(one.path.lastIndexOf("/") + 1),
        files: null,
        fresh: 0,
        watched: true,
      });
    }
    return list;
  }, [found, watched]);

  const words = search.trim().toLowerCase();
  const shown = rows.filter((one) => !words || one.path.toLowerCase().includes(words));
  const toAdd = rows.filter((one) => isPicked(one.folderId) && !watchedIds.has(one.folderId));
  const toRemove = watched.filter((one) => !isPicked(one.folderId));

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
      if (more) toast.info("More files are waiting. Press Bring In again for the rest.");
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
    <section className="flex flex-col gap-3" aria-label="Folders with media">
      <div className="flex flex-col gap-0.5">
        <p className="text-sm font-medium">Folders with videos, sounds or pictures</p>
        <p className="text-muted-foreground text-sm">
          Tick the folders to bring in. What is in them now comes into the Library, and anything
          added later comes in by itself.
        </p>
      </div>

      {found === null && !failed && (
        <div className="flex flex-col gap-2" aria-label="Reading your OneDrive">
          <p className="text-muted-foreground text-sm">Reading your OneDrive</p>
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
          No videos, sounds or pictures in your OneDrive yet. Once some are there, open this page
          again and they show up here.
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
                aria-label="Search folders"
                className="pl-8"
              />
            </div>
          )}
          {shown.length === 0 ? (
            <p className="text-muted-foreground text-sm">No folders match.</p>
          ) : (
            <ul className="flex max-h-96 flex-col gap-1 overflow-y-auto text-sm">
              {shown.map((one) => {
                const id = `onedrive-folder-${one.folderId}`;
                const label = one.path === "/" ? "All of OneDrive" : one.path;
                return (
                  <li
                    key={one.folderId}
                    className="hover:bg-muted/50 flex items-center gap-3 rounded-lg px-2 py-1.5"
                  >
                    <Checkbox
                      id={id}
                      checked={isPicked(one.folderId)}
                      disabled={busy}
                      onCheckedChange={(on) =>
                        setChanged((before) => new Map(before).set(one.folderId, on === true))
                      }
                      aria-label={`Bring in ${label}`}
                    />
                    <label
                      htmlFor={id}
                      className="flex min-w-0 flex-1 cursor-pointer items-center gap-2"
                    >
                      <Folder className="text-muted-foreground size-4 shrink-0" />
                      <span className="flex min-w-0 flex-col">
                        <span className="truncate font-medium">{one.name}</span>
                        {one.path !== "/" && (
                          <span className="text-muted-foreground truncate text-xs">{one.path}</span>
                        )}
                      </span>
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
              Your OneDrive is very big, so only the first part was read. Search for a folder by
              name if it is not listed.
            </p>
          )}
          <div className="flex items-center justify-between gap-3">
            <span className="text-muted-foreground text-sm">
              {plural(rows.filter((one) => isPicked(one.folderId)).length, "folder")} ticked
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

/** What came in from OneDrive lately, and why anything did not. */
export function OneDriveImports({ imports }: { imports: OneDriveImportRow[] }) {
  return (
    <section className="flex flex-col gap-3" aria-label="Brought in from OneDrive">
      <p className="text-sm font-medium">Brought in from OneDrive</p>
      <ul className="flex flex-col gap-2 text-sm">
        {imports.map((one) => (
          <li key={one._id} className="flex flex-col gap-0.5">
            <span className="flex items-center justify-between gap-3">
              <span className="min-w-0 truncate">
                <span className="font-medium">{one.name}</span>
                <span className="text-muted-foreground"> · {parentOf(one.path)}</span>
              </span>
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
  );
}

/** Finished files automations sent to OneDrive lately, with a way to send a failed one again. */
export function OneDriveSends({ sends }: { sends: OneDriveSendRow[] }) {
  const sendAgain = useMutation(api.oneDriveSend.sendAgain);
  const [busy, setBusy] = useState<string | null>(null);

  async function again(sendId: Id<"oneDriveSends">) {
    setBusy(sendId);
    try {
      await sendAgain({ sendId });
    } catch (caught) {
      toast.error(errorMessage(caught, "That file could not be sent again."));
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="flex flex-col gap-3" aria-label="Sent to OneDrive">
      <p className="text-sm font-medium">Sent to OneDrive</p>
      <ul className="flex flex-col gap-2 text-sm">
        {sends.map((one) => (
          <li key={one._id} className="flex flex-col gap-0.5">
            <span className="flex items-center justify-between gap-3">
              <span className="min-w-0 truncate">
                <span className="font-medium">{one.name}</span>
                <span className="text-muted-foreground">
                  {" "}
                  · {one.automationName} ·{" "}
                  {one.oneDrivePath ? parentOf(one.oneDrivePath) : one.folder}
                </span>
              </span>
              {one.status === "failed" ? (
                <Button
                  size="sm"
                  variant="ghost"
                  className="shrink-0"
                  disabled={busy !== null}
                  onClick={() => void again(one._id)}
                >
                  Send Again
                </Button>
              ) : one.status === "done" ? (
                one.webUrl ? (
                  <a
                    href={one.webUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="text-muted-foreground shrink-0 underline-offset-4 hover:underline"
                  >
                    Open in OneDrive
                  </a>
                ) : (
                  <span className="text-muted-foreground shrink-0">Sent</span>
                )
              ) : (
                <span className="text-muted-foreground shrink-0 tabular-nums">
                  {one.size > 0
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
  );
}
