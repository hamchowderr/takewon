"use client";

import { Folder, Search } from "lucide-react";
import { useEffect, useEffectEvent, useMemo, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { errorMessage } from "@/lib/catalog";
import { useActiveTeam } from "@/lib/team-context";

/**
 * What Dropbox, Google Drive and OneDrive share in Settings: the list of folders with
 * media to tick, and the lists of what came in and what was sent.
 */

export function plural(count: number, word: string) {
  return `${count.toLocaleString()} ${word}${count === 1 ? "" : "s"}`;
}

/** "/Raw footage/Day 1/clip.mp4" gives "/Raw footage/Day 1". */
export function parentOf(path: string): string {
  const cut = path.lastIndexOf("/");
  return cut > 0 ? path.slice(0, cut) : "/";
}

/** A folder in the list. `key` tells folders apart; `path` shows under the name. */
export type FolderRow = {
  key: string;
  /** What Bring In sends for this folder: its path or the drive's folder id. */
  id: string;
  name: string;
  path?: string;
  /** How the folder is named on its tick box, e.g. "All of Dropbox". */
  label: string;
  files: number | null;
  fresh: number;
  watched: boolean;
};

type FolderScan = { folders: FolderRow[]; partial: boolean };

/** How many files a folder holds, and how many of them are not in the Library yet. */
export function folderCount(one: Pick<FolderRow, "watched" | "files" | "fresh">): string {
  if (one.watched) return "Watching";
  if (one.files === null) return "";
  if (one.fresh === one.files) return plural(one.files, "file");
  if (one.fresh === 0) return "All in the Library";
  return `${one.fresh.toLocaleString()} new of ${one.files.toLocaleString()}`;
}

/** The toast after Bring In: what started coming in, and what stopped being watched. */
export function bringInSummary(added: number, started: number, removed: number): string {
  const said: string[] = [];
  if (added > 0) {
    said.push(
      started > 0
        ? `${plural(started, "file")} on the way to the Library`
        : `Watching ${plural(added, "folder")}`,
    );
  }
  if (removed > 0) said.push(`stopped watching ${plural(removed, "folder")}`);
  const text = said.join(", ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}

type Watched<Id> = { _id: Id; key: string };

/**
 * Reads the drive's folders, again after each Bring In. `refreshing` is true while a
 * newer read than the one shown is under way.
 */
function useDriveScan(
  scan: (organizationId: string) => Promise<FolderScan>,
  initial: FolderScan | null,
  service: string,
) {
  const team = useActiveTeam();
  const [found, setFound] = useState<FolderScan | null>(initial);
  const [failed, setFailed] = useState(false);
  const [round, setRound] = useState(0);
  const [finishedRound, setFinishedRound] = useState(-1);
  const readDrive = useEffectEvent((organizationId: string) => scan(organizationId));

  useEffect(() => {
    let current = true;
    readDrive(team.id)
      .then((result) => {
        if (!current) return;
        setFailed(false);
        setFound(result);
      })
      .catch((caught) => {
        if (!current) return;
        setFailed(true);
        toast.error(errorMessage(caught, `${service} could not be read. Try again.`));
      })
      .finally(() => {
        if (current) setFinishedRound(round);
      });
    return () => {
      current = false;
    };
  }, [team.id, round, service]);

  return {
    teamId: team.id,
    found,
    failed,
    refreshing: finishedRound !== round,
    rescan: () => setRound((n) => n + 1),
  };
}

/** The scan's rows, with watched folders the scan did not list added so they can be unticked. */
function withWatched<W extends Watched<unknown>>(
  found: FolderScan | null,
  watched: W[],
  watchedKeys: Set<string>,
  watchedRow: (one: W) => FolderRow,
): FolderRow[] {
  const list = (found?.folders ?? []).map((one) => ({
    ...one,
    watched: one.watched || watchedKeys.has(one.key),
  }));
  const listed = new Set(list.map((one) => one.key));
  for (const one of watched) if (!listed.has(one.key)) list.push(watchedRow(one));
  return list;
}

/**
 * Stops watching the unticked folders, then brings in the ticked ones 50 at a time.
 * `more` says files are still waiting for another press.
 */
async function bringIn<Id>(
  removing: Id[],
  adding: string[],
  remove: (folderId: Id) => Promise<unknown>,
  pullIn: (ids: string[]) => Promise<{ started: number; more: boolean }>,
): Promise<{ started: number; more: boolean }> {
  for (const folderId of removing) await remove(folderId);
  let started = 0;
  let more = false;
  for (let i = 0; i < adding.length; i += 50) {
    const outcome = await pullIn(adding.slice(i, i + 50));
    started += outcome.started;
    more ||= outcome.more;
  }
  return { started, more };
}

/** The one button's words: what pressing it does. */
function applyLabel(adding: number, removing: number): string {
  if (adding > 0) return `Bring In ${plural(adding, "Folder")}`;
  if (removing > 0) return `Stop Watching ${plural(removing, "Folder")}`;
  return "Bring In";
}

/**
 * Every folder in the person's cloud drive that holds videos, sounds or pictures, read in
 * one go, with tick boxes. One press watches the ticked folders, brings in what is in
 * them, and stops watching the ones unticked.
 */
export function CloudFolderPicker<W extends Watched<unknown>>({
  service,
  note = "",
  idPrefix,
  scan,
  initial = null,
  checkingNote,
  watched,
  watchedRow,
  pullIn,
  remove,
}: {
  /** The drive's name in sentences: "Dropbox", "Google Drive", "OneDrive". */
  service: string;
  /** A sentence added to the explanation, e.g. that team folders are included. */
  note?: string;
  idPrefix: string;
  scan: (organizationId: string) => Promise<FolderScan>;
  /** The last scan, shown while the drive is read again. */
  initial?: FolderScan | null;
  /** Said beside the count while the drive is read again. */
  checkingNote?: string;
  watched: W[];
  /** A watched folder the scan did not list (no media right in it), so it can be unticked. */
  watchedRow: (one: W) => FolderRow;
  /** Brings in folders by their `id` (a path or the drive's folder id). */
  pullIn: (organizationId: string, ids: string[]) => Promise<{ started: number; more: boolean }>;
  remove: (folderId: W["_id"]) => Promise<unknown>;
}) {
  const drive = useDriveScan(scan, initial, service);
  // Only what the person changed; anything else is ticked when it is watched now.
  const [changed, setChanged] = useState<Map<string, boolean>>(new Map());
  const [search, setSearch] = useState("");
  const [busy, setBusy] = useState(false);

  const watchedKeys = useMemo(() => new Set(watched.map((one) => one.key)), [watched]);
  const isPicked = (key: string) => changed.get(key) ?? watchedKeys.has(key);
  const rows = useMemo(
    () => withWatched(drive.found, watched, watchedKeys, watchedRow),
    [drive.found, watched, watchedKeys, watchedRow],
  );

  const words = search.trim().toLowerCase();
  const shown = rows.filter(
    (one) => !words || (one.path ?? one.name).toLowerCase().includes(words),
  );
  const toAdd = rows.filter((one) => isPicked(one.key) && !watchedKeys.has(one.key));
  const toRemove = watched.filter((one) => !isPicked(one.key));
  const nothingToDo = toAdd.length === 0 && toRemove.length === 0;

  async function apply() {
    setBusy(true);
    try {
      const { started, more } = await bringIn(
        toRemove.map((one) => one._id),
        toAdd.map((one) => one.id),
        remove,
        (ids) => pullIn(drive.teamId, ids),
      );
      toast.success(bringInSummary(toAdd.length, started, toRemove.length));
      if (more) toast.info("More files are waiting. Press Bring In again for the rest.");
      setChanged(new Map());
      drive.rescan();
    } catch (caught) {
      toast.error(errorMessage(caught, "Those folders could not be brought in."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="flex flex-col gap-3" aria-label="Folders With Media">
      <PickerIntro note={note} />

      <ScanState
        service={service}
        found={drive.found}
        failed={drive.failed}
        empty={rows.length === 0}
        onRetry={drive.rescan}
      />

      {rows.length > 0 && (
        <FolderPanel
          service={service}
          rows={rows}
          shown={shown}
          search={search}
          onSearch={setSearch}
          idPrefix={idPrefix}
          isPicked={isPicked}
          busy={busy}
          onPick={(key, on) => setChanged((before) => new Map(before).set(key, on))}
          partial={drive.found?.partial === true}
          checking={checkingNote && drive.refreshing ? checkingNote : null}
          action={applyLabel(toAdd.length, toRemove.length)}
          canApply={!nothingToDo}
          onApply={apply}
        />
      )}
    </section>
  );
}

function PickerIntro({ note }: { note: string }) {
  return (
    <div className="flex flex-col gap-0.5">
      <p className="text-sm font-medium">Folders with videos, sounds or pictures</p>
      <p className="text-muted-foreground text-sm">
        Tick the folders to bring in. What is in them now comes into the Library, and anything added
        later comes in by itself.{note ? ` ${note}` : ""}
      </p>
    </div>
  );
}

/** The folders to tick, with search, the count ticked and the one button. */
function FolderPanel({
  service,
  rows,
  shown,
  search,
  onSearch,
  idPrefix,
  isPicked,
  busy,
  onPick,
  partial,
  checking,
  action,
  canApply,
  onApply,
}: {
  service: string;
  rows: FolderRow[];
  shown: FolderRow[];
  search: string;
  onSearch: (value: string) => void;
  idPrefix: string;
  isPicked: (key: string) => boolean;
  busy: boolean;
  onPick: (key: string, on: boolean) => void;
  partial: boolean;
  checking: string | null;
  action: string;
  canApply: boolean;
  onApply: () => void;
}) {
  return (
    <>
      {rows.length > 8 && <FolderSearch value={search} onChange={onSearch} />}
      <FolderList
        shown={shown}
        idPrefix={idPrefix}
        isPicked={isPicked}
        disabled={busy}
        onPick={onPick}
      />
      {partial && (
        <p className="text-muted-foreground text-sm">
          Your {service} is very big, so only the first part was read. Search for a folder by name
          if it is not listed.
        </p>
      )}
      <div className="flex items-center justify-between gap-3">
        <span className="text-muted-foreground text-sm">
          {plural(rows.filter((one) => isPicked(one.key)).length, "folder")} ticked
          {checking && ` · ${checking}`}
        </span>
        <Button size="sm" disabled={busy || !canApply} onClick={onApply}>
          {busy ? "Bringing In" : action}
        </Button>
      </div>
    </>
  );
}

/** Reading the drive, a way to try again, or that it holds no media yet. */
function ScanState({
  service,
  found,
  failed,
  empty,
  onRetry,
}: {
  service: string;
  found: FolderScan | null;
  failed: boolean;
  empty: boolean;
  onRetry: () => void;
}) {
  if (found === null && failed) {
    return (
      <div>
        <Button size="sm" variant="outline" onClick={onRetry}>
          Try Again
        </Button>
      </div>
    );
  }
  if (found === null) {
    return (
      <div className="flex flex-col gap-2" aria-label={`Reading your ${service}`}>
        <p className="text-muted-foreground text-sm">Reading your {service}</p>
        <Skeleton className="h-8 rounded-lg" />
        <Skeleton className="h-8 rounded-lg" />
        <Skeleton className="h-8 rounded-lg" />
      </div>
    );
  }
  if (!empty) return null;
  return (
    <p className="text-muted-foreground text-sm">
      No videos, sounds or pictures in your {service} yet. Once some are there, open this page again
      and they show up here.
    </p>
  );
}

function FolderList({
  shown,
  idPrefix,
  isPicked,
  disabled,
  onPick,
}: {
  shown: FolderRow[];
  idPrefix: string;
  isPicked: (key: string) => boolean;
  disabled: boolean;
  onPick: (key: string, on: boolean) => void;
}) {
  if (shown.length === 0) return <p className="text-muted-foreground text-sm">No folders match.</p>;
  return (
    <ul className="flex max-h-96 flex-col gap-1 overflow-y-auto text-sm">
      {shown.map((one) => (
        <FolderItem
          key={one.key}
          folder={one}
          id={`${idPrefix}-${one.key}`}
          picked={isPicked(one.key)}
          disabled={disabled}
          onPick={(on) => onPick(one.key, on)}
        />
      ))}
    </ul>
  );
}

function FolderSearch({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  return (
    <div className="relative">
      <Search className="text-muted-foreground pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2" />
      <Input
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder="Search folders"
        aria-label="Search Folders"
        className="pl-8"
      />
    </div>
  );
}

function FolderItem({
  folder,
  id,
  picked,
  disabled,
  onPick,
}: {
  folder: FolderRow;
  id: string;
  picked: boolean;
  disabled: boolean;
  onPick: (on: boolean) => void;
}) {
  return (
    <li className="hover:bg-muted/50 flex items-center gap-3 rounded-lg px-2 py-1.5">
      <Checkbox
        id={id}
        checked={picked}
        disabled={disabled}
        onCheckedChange={(on) => onPick(on === true)}
        aria-label={`Bring in ${folder.label}`}
      />
      <label htmlFor={id} className="flex min-w-0 flex-1 cursor-pointer items-center gap-2">
        <Folder className="text-muted-foreground size-4 shrink-0" />
        <span className="flex min-w-0 flex-col">
          <span className="truncate font-medium">{folder.name}</span>
          {folder.path && folder.path !== "/" && (
            <span className="text-muted-foreground truncate text-xs">{folder.path}</span>
          )}
        </span>
      </label>
      <span className="text-muted-foreground shrink-0 text-xs tabular-nums">
        {folderCount(folder)}
      </span>
    </li>
  );
}
