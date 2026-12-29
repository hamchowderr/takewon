"use client";

import { api } from "@convex/_generated/api";
import { baseName, isFolderKey, parentOf } from "@takewon/automation-core";
import { useAction, useQuery } from "convex/react";
import { FolderInput, FolderPlus, RefreshCw, Search, Trash2, Upload, X } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { type DragEvent, useMemo, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { NeedsToolkit } from "@/components/uploads/needs-toolkit";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { errorMessage } from "@/lib/catalog";
import { useActiveTeam } from "@/lib/team-context";
import { cn } from "@/lib/utils";

import { FilePreview } from "./file-preview";
import { DeleteDialog, FolderPath, UploadProgress } from "./files-parts";
import { MoveDialog } from "./move-dialog";
import { EntryMenu, FileRow, FolderRow, SortHead } from "./file-rows";
import {
  ROW_DRAG,
  type SortBy,
  TOP_NAME,
  describe,
  leftBehindNote,
  sortRows,
} from "./files-entries";
import { useFolderListing } from "./use-folder-listing";
import { useFileUploads } from "./use-file-uploads";
import { NameDialog } from "./name-dialog";

/**
 * The team's storage, one folder at a time. Already less complex than before this split;
 * making it simpler is dash-rqps.11, which removes the line below.
 */
// fallow-ignore-next-line complexity
export function FilesView() {
  const team = useActiveTeam();
  const router = useRouter();
  const pathname = usePathname();
  const prefix = useSearchParams().get("path") ?? "";

  const storage = useQuery(api.library.storage.get, { organizationId: team.id });
  // Where the team posts, so a video lists only the apps it is posted to that it fits.
  const goals = useQuery(api.storyboards.contentGoals.get, { organizationId: team.id });
  const createFolder = useAction(api.library.files.createFolder);
  const renameEntry = useAction(api.library.files.rename);
  const moveEntries = useAction(api.library.files.move);
  const removeEntries = useAction(api.library.files.remove);
  const linkFor = useAction(api.library.files.linkFor);
  const { listing, live, refreshing, error, refresh, loadMore, loadingMore } = useFolderListing(
    team.id,
    prefix,
    storage,
  );
  const { input, active, choose, upload } = useFileUploads(team.id, prefix, refresh);

  const [selection, setSelection] = useState<{ prefix: string; keys: Set<string> }>({
    prefix: "",
    keys: new Set(),
  });
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<{ by: SortBy; down: boolean }>({ by: "name", down: false });
  const [naming, setNaming] = useState<"folder" | { key: string } | null>(null);
  const [moving, setMoving] = useState<string[] | null>(null);
  const [deleting, setDeleting] = useState<string[] | null>(null);
  const [opened, setOpened] = useState<string | null>(null);
  const [dropOn, setDropOn] = useState<string | null>(null);
  const [draggingIn, setDraggingIn] = useState(false);

  const selected = selection.prefix === prefix ? selection.keys : new Set<string>();
  const rows = useMemo(() => sortRows(listing, search, sort), [listing, search, sort]);
  const visibleKeys = [...rows.folders, ...rows.files].map((entry) => entry.key);
  const openedFile = listing?.files.find((file) => file.key === opened);

  function open(folder: string) {
    setSearch("");
    router.push(folder ? `${pathname}?path=${encodeURIComponent(folder)}` : pathname);
  }

  function toggle(key: string, on: boolean) {
    const keys = new Set(selected);
    if (on) keys.add(key);
    else keys.delete(key);
    setSelection({ prefix, keys });
  }

  /** Runs one change, says how it went, and reads the folder again either way. */
  async function change<T>(doing: string, work: () => Promise<T>, done: (result: T) => string) {
    const id = toast.loading(doing);
    try {
      toast.success(done(await work()), { id });
      setSelection({ prefix, keys: new Set() });
    } catch (caught) {
      toast.error(errorMessage(caught, "That did not work. Check your storage and try again."), {
        id,
      });
    }
    refresh();
  }

  function move(keys: string[], toFolder: string) {
    const staying = keys.filter((key) => parentOf(key) !== toFolder && key !== toFolder);
    if (staying.length === 0) return;
    void change(
      `Moving ${describe(staying)}…`,
      () => moveEntries({ organizationId: team.id, keys: staying, toFolder }),
      (result) =>
        `Moved ${describe(staying)} to ${toFolder ? baseName(toFolder) : TOP_NAME}.${leftBehindNote(result.leftBehind)}`,
    );
  }

  async function download(key: string) {
    try {
      const link = document.createElement("a");
      link.href = await linkFor({ organizationId: team.id, key, use: "download" });
      link.click();
    } catch {
      toast.error("The download could not be started.");
    }
  }

  async function copyLink(key: string) {
    try {
      await navigator.clipboard.writeText(
        await linkFor({ organizationId: team.id, key, use: "share" }),
      );
      toast.success("Link copied. It works for seven days.");
    } catch {
      toast.error("The link could not be copied.");
    }
  }

  // Dragging rows: onto a folder row or a folder in the path moves them there.
  function dragStart(event: DragEvent, key: string) {
    const keys = selected.has(key) ? [...selected] : [key];
    event.dataTransfer.setData(ROW_DRAG, JSON.stringify(keys));
    event.dataTransfer.effectAllowed = "move";
  }
  function dropTarget(folder: string) {
    return {
      onDragOver: (event: DragEvent) => {
        if (!event.dataTransfer.types.includes(ROW_DRAG)) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = "move";
        setDropOn(folder);
      },
      onDragLeave: () => setDropOn((current) => (current === folder ? null : current)),
      onDrop: (event: DragEvent) => {
        const data = event.dataTransfer.getData(ROW_DRAG);
        if (!data) return;
        event.preventDefault();
        event.stopPropagation();
        setDropOn(null);
        const keys = (JSON.parse(data) as string[]).filter(
          (key) => !(isFolderKey(key) && folder.startsWith(key)),
        );
        move(keys, folder);
      },
      "data-drop": dropOn === folder,
    };
  }

  if (storage === undefined) {
    return <Skeleton className="h-64 rounded-xl" />;
  }
  if (storage === null) {
    return <NeedsToolkit />;
  }

  const allSelected = visibleKeys.length > 0 && visibleKeys.every((key) => selected.has(key));
  const menu = (key: string, name: string, file: boolean) => (
    <EntryMenu
      name={name}
      onDownload={file ? () => void download(key) : undefined}
      onCopyLink={file ? () => void copyLink(key) : undefined}
      onRename={() => setNaming({ key })}
      onMove={() => setMoving([key])}
      onDelete={() => setDeleting([key])}
    />
  );

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <FolderPath prefix={prefix} onOpen={open} dropTarget={dropTarget} />

        {selected.size > 0 ? (
          <div className="flex h-8 items-center gap-2 text-sm">
            <span className="text-muted-foreground tabular-nums">{selected.size} selected</span>
            <Button variant="outline" size="sm" onClick={() => setMoving([...selected])}>
              <FolderInput />
              Move
            </Button>
            <Button variant="destructive" size="sm" onClick={() => setDeleting([...selected])}>
              <Trash2 />
              Delete
            </Button>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Clear the selection"
              onClick={() => setSelection({ prefix, keys: new Set() })}
            >
              <X />
            </Button>
          </div>
        ) : (
          <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
            <div className="relative w-full sm:w-64">
              <Search
                className="text-muted-foreground pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2"
                aria-hidden="true"
              />
              <Input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Find in this folder"
                aria-label="Find in this folder"
                className="pl-8"
              />
            </div>
            <Button
              variant="ghost"
              size="icon"
              aria-label="Refresh"
              title="Refresh"
              disabled={refreshing}
              onClick={refresh}
            >
              <RefreshCw className={cn(refreshing && "animate-spin")} />
            </Button>
            <Button variant="outline" onClick={() => setNaming("folder")}>
              <FolderPlus />
              New folder
            </Button>
            <input
              ref={input}
              type="file"
              multiple
              className="sr-only"
              aria-label="Choose files to upload"
              onChange={(event) => {
                if (event.target.files?.length) void upload(event.target.files);
                event.target.value = "";
              }}
            />
            <Button onClick={() => void choose()}>
              <Upload />
              Upload
            </Button>
          </div>
        )}
      </div>

      <UploadProgress active={active} />

      {error && !live ? (
        <div className="flex flex-col items-start gap-3 rounded-xl bg-surface p-6">
          <p className="text-muted-foreground text-sm">{error}</p>
          <Button size="sm" variant="outline" onClick={refresh}>
            Try again
          </Button>
        </div>
      ) : !listing ? (
        <Skeleton className="h-64 rounded-xl" />
      ) : (
        <div
          data-dragging={draggingIn}
          aria-busy={refreshing}
          className="data-[dragging=true]:bg-accent/40 -my-2 rounded-xl transition-colors"
          onDragOver={(event) => {
            if (!event.dataTransfer.types.includes("Files")) return;
            event.preventDefault();
            setDraggingIn(true);
          }}
          onDragLeave={() => setDraggingIn(false)}
          onDrop={(event) => {
            setDraggingIn(false);
            if (event.dataTransfer.files.length === 0) return;
            event.preventDefault();
            void upload(event.dataTransfer.files);
          }}
        >
          <Table rows="spaced">
            <TableHeader>
              <TableRow>
                <TableHead className="w-10">
                  <Checkbox
                    checked={allSelected}
                    disabled={visibleKeys.length === 0}
                    aria-label="Select everything in this folder"
                    onCheckedChange={(on) =>
                      setSelection({ prefix, keys: new Set(on === true ? visibleKeys : []) })
                    }
                  />
                </TableHead>
                <SortHead by="name" label="Name" sort={sort} onSort={setSort} />
                {/* A phone keeps the name; a tablet adds size and date; the details come
                  back where the table has room for them, so nothing scrolls sideways. */}
                <TableHead className="hidden lg:table-cell">Type</TableHead>
                <TableHead className="hidden lg:table-cell">Length</TableHead>
                <TableHead className="hidden lg:table-cell">Picture size</TableHead>
                <TableHead className="hidden lg:table-cell">Platforms</TableHead>
                <SortHead
                  by="size"
                  label="Size"
                  className="hidden sm:table-cell"
                  sort={sort}
                  onSort={setSort}
                />
                <SortHead
                  by="changed"
                  label="Changed"
                  className="hidden sm:table-cell"
                  sort={sort}
                  onSort={setSort}
                />
                <TableHead>
                  <span className="sr-only">Actions</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.folders.map((folder) => (
                <FolderRow
                  key={folder.key}
                  folder={folder}
                  checked={selected.has(folder.key)}
                  onCheckedChange={(on) => toggle(folder.key, on)}
                  onDragStart={(event) => dragStart(event, folder.key)}
                  onOpen={() => open(folder.key)}
                  menu={menu(folder.key, folder.name, false)}
                  drop={dropTarget(folder.key)}
                />
              ))}
              {rows.files.map((file) => (
                <FileRow
                  key={file.key}
                  file={file}
                  apps={goals?.apps}
                  checked={selected.has(file.key)}
                  onCheckedChange={(on) => toggle(file.key, on)}
                  onDragStart={(event) => dragStart(event, file.key)}
                  onOpen={() => setOpened(file.key)}
                  menu={menu(file.key, file.name, true)}
                />
              ))}
              {visibleKeys.length === 0 && (
                <TableRow className="hover:bg-transparent">
                  <TableCell colSpan={9} className="text-muted-foreground py-10 text-center">
                    {search.trim()
                      ? `Nothing in this folder matches "${search.trim()}".`
                      : "This folder is empty. Drop files here, or move some in."}
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
          {listing.next && (
            <div className="flex justify-center p-2">
              <Button
                variant="ghost"
                size="sm"
                disabled={loadingMore}
                onClick={() => void loadMore()}
              >
                {loadingMore ? "Loading…" : "Show more"}
              </Button>
            </div>
          )}
        </div>
      )}

      {naming === "folder" && (
        <NameDialog
          title="New folder"
          description={`It is made inside ${prefix ? baseName(prefix) : TOP_NAME}.`}
          action="Create folder"
          startWith=""
          onClose={() => setNaming(null)}
          onSubmit={(name) => {
            setNaming(null);
            void change(
              "Making the folder…",
              () => createFolder({ organizationId: team.id, prefix, name }),
              () => `Made the folder "${name}".`,
            );
          }}
        />
      )}
      {naming !== null && naming !== "folder" && (
        <NameDialog
          title={`Rename ${isFolderKey(naming.key) ? "folder" : "file"}`}
          description={
            isFolderKey(naming.key)
              ? "Everything inside comes along, and automations that watch it follow."
              : "Anything that uses this file keeps working under the new name."
          }
          action="Rename"
          startWith={baseName(naming.key)}
          keepEnding={
            isFolderKey(naming.key) ? undefined : /\.[A-Za-z0-9]+$/.exec(baseName(naming.key))?.[0]
          }
          onClose={() => setNaming(null)}
          onSubmit={(name) => {
            const { key } = naming;
            setNaming(null);
            void change(
              `Renaming "${baseName(key)}"…`,
              () => renameEntry({ organizationId: team.id, key, name }),
              (result) => `Renamed to "${name}".${leftBehindNote(result.leftBehind)}`,
            );
          }}
        />
      )}
      {moving && (
        <MoveDialog
          organizationId={team.id}
          bucket={TOP_NAME}
          keys={moving}
          startAt={prefix}
          onClose={() => setMoving(null)}
          onMove={(toFolder) => {
            const keys = moving;
            setMoving(null);
            move(keys, toFolder);
          }}
        />
      )}
      {deleting && (
        <DeleteDialog
          keys={deleting}
          onCancel={() => setDeleting(null)}
          onDelete={() => {
            const keys = deleting;
            setDeleting(null);
            void change(
              `Deleting ${describe(keys)}…`,
              () => removeEntries({ organizationId: team.id, keys }),
              (result) =>
                result.leftBehind > 0
                  ? `Deleted ${result.removed} files. ${result.leftBehind} could not be deleted.`
                  : `Deleted ${describe(keys)}.`,
            );
          }}
        />
      )}
      {openedFile && (
        <FilePreview
          organizationId={team.id}
          file={openedFile}
          onDownload={() => void download(openedFile.key)}
          onCopyLink={() => void copyLink(openedFile.key)}
          onClose={() => setOpened(null)}
        />
      )}
    </>
  );
}
