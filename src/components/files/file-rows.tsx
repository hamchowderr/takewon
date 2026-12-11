"use client";

import { fileDetailColumns } from "@takewon/automation-core";
import {
  ArrowDown,
  ArrowUp,
  Download,
  Ellipsis,
  Folder,
  FolderInput,
  Link2,
  Pencil,
  Trash2,
} from "lucide-react";
import type { DragEvent, ReactNode } from "react";

import { PlatformFits, PlatformTag } from "@/components/platform-tag";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { TableCell, TableHead, TableRow } from "@/components/ui/table";
import { formatBytes } from "@/lib/catalog";

import {
  changedAt,
  type FileEntry,
  type FolderEntry,
  KIND_ICONS,
  KIND_NAMES,
  type SortBy,
  USED_AS,
} from "./files-entries";

/** A column heading that sorts the folder by that column, and flips on a second press. */
export function SortHead({
  by,
  label,
  className,
  sort,
  onSort,
}: {
  by: SortBy;
  label: string;
  className?: string;
  sort: { by: SortBy; down: boolean };
  onSort: (sort: { by: SortBy; down: boolean }) => void;
}) {
  return (
    <TableHead
      className={className}
      aria-sort={sort.by === by ? (sort.down ? "descending" : "ascending") : undefined}
    >
      <button
        type="button"
        className="hover:text-foreground -mx-1 inline-flex items-center gap-1 rounded-sm px-1"
        onClick={() => onSort({ by, down: sort.by === by ? !sort.down : by !== "name" })}
      >
        {label}
        {sort.by === by &&
          (sort.down ? (
            <ArrowDown className="size-3.5" aria-hidden="true" />
          ) : (
            <ArrowUp className="size-3.5" aria-hidden="true" />
          ))}
      </button>
    </TableHead>
  );
}

/** A row's actions: download and copy link for a file, then rename, move and delete. */
export function EntryMenu({
  name,
  onDownload,
  onCopyLink,
  onRename,
  onMove,
  onDelete,
}: {
  name: string;
  // Only files can be downloaded or linked to.
  onDownload?: () => void;
  onCopyLink?: () => void;
  onRename: () => void;
  onMove: () => void;
  onDelete: () => void;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon-sm" aria-label={`Actions for ${name}`}>
          <Ellipsis />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-44">
        {onDownload && onCopyLink && (
          <>
            <DropdownMenuItem onSelect={onDownload}>
              <Download />
              Download
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={onCopyLink}>
              <Link2 />
              Copy link
            </DropdownMenuItem>
            <DropdownMenuSeparator />
          </>
        )}
        <DropdownMenuItem onSelect={onRename}>
          <Pencil />
          Rename
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={onMove}>
          <FolderInput />
          Move to…
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem variant="destructive" onSelect={onDelete}>
          <Trash2 />
          Delete
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

type RowProps = {
  checked: boolean;
  onCheckedChange: (on: boolean) => void;
  onDragStart: (event: DragEvent) => void;
  onOpen: () => void;
  menu: ReactNode;
};

/** A folder in the table: opens on its name, and takes rows dropped onto it. */
export function FolderRow({
  folder,
  checked,
  onCheckedChange,
  onDragStart,
  onOpen,
  menu,
  drop,
}: RowProps & { folder: FolderEntry; drop: object }) {
  return (
    <TableRow
      draggable
      onDragStart={onDragStart}
      data-state={checked ? "selected" : undefined}
      className="data-[drop=true]:bg-accent data-[drop=true]:outline-primary data-[drop=true]:outline-2 data-[drop=true]:-outline-offset-2"
      {...drop}
    >
      <TableCell>
        <Checkbox
          checked={checked}
          aria-label={`Select ${folder.name}`}
          onCheckedChange={(on) => onCheckedChange(on === true)}
        />
      </TableCell>
      <TableCell className="max-w-0 font-medium sm:w-2/5">
        <button
          type="button"
          className="flex max-w-full items-center gap-2 rounded-sm underline-offset-4 outline-none hover:underline focus-visible:underline"
          onClick={onOpen}
        >
          <Folder
            className="fill-muted-foreground/20 text-muted-foreground size-4 shrink-0"
            aria-hidden="true"
          />
          <span className="truncate">{folder.name}</span>
        </button>
      </TableCell>
      <TableCell className="text-muted-foreground hidden lg:table-cell">Folder</TableCell>
      <TableCell className="text-muted-foreground hidden lg:table-cell">–</TableCell>
      <TableCell className="text-muted-foreground hidden lg:table-cell">–</TableCell>
      <TableCell className="text-muted-foreground hidden lg:table-cell">–</TableCell>
      <TableCell className="text-muted-foreground hidden sm:table-cell">–</TableCell>
      <TableCell className="text-muted-foreground hidden sm:table-cell">–</TableCell>
      <TableCell className="text-right">{menu}</TableCell>
    </TableRow>
  );
}

/** A file in the table, with its details once they are read. */
export function FileRow({
  file,
  apps,
  checked,
  onCheckedChange,
  onDragStart,
  onOpen,
  menu,
}: RowProps & { file: FileEntry; apps: Parameters<typeof PlatformFits>[0]["apps"] }) {
  const Icon = KIND_ICONS[file.kind];
  const columns = file.details ? fileDetailColumns(file.details) : null;
  return (
    <TableRow draggable onDragStart={onDragStart} data-state={checked ? "selected" : undefined}>
      <TableCell>
        <Checkbox
          checked={checked}
          aria-label={`Select ${file.name}`}
          onCheckedChange={(on) => onCheckedChange(on === true)}
        />
      </TableCell>
      <TableCell className="max-w-0 font-medium sm:w-2/5">
        <div className="flex items-center gap-2">
          <button
            type="button"
            className="flex min-w-0 items-center gap-2 rounded-sm underline-offset-4 outline-none hover:underline focus-visible:underline"
            onClick={onOpen}
          >
            <Icon className="text-muted-foreground size-4 shrink-0" aria-hidden="true" />
            <span className="truncate">{file.name}</span>
          </button>
          {file.usedAs && <Badge variant="secondary">{USED_AS[file.usedAs]}</Badge>}
        </div>
      </TableCell>
      <TableCell className="text-muted-foreground hidden lg:table-cell whitespace-nowrap">
        {columns?.type ?? KIND_NAMES[file.kind]}
      </TableCell>
      <TableCell className="text-muted-foreground hidden lg:table-cell whitespace-nowrap tabular-nums">
        {columns?.length ?? "–"}
      </TableCell>
      <TableCell className="text-muted-foreground hidden lg:table-cell whitespace-nowrap tabular-nums">
        {columns?.picture ?? "–"}
      </TableCell>
      <TableCell className="text-muted-foreground hidden lg:table-cell whitespace-nowrap">
        {file.platform ? (
          <PlatformTag platform={file.platform} />
        ) : file.kind === "video" && file.details ? (
          <PlatformFits video={file.details} apps={apps} />
        ) : null}
      </TableCell>
      <TableCell className="text-muted-foreground hidden sm:table-cell whitespace-nowrap tabular-nums">
        {formatBytes(file.size)}
      </TableCell>
      <TableCell className="text-muted-foreground hidden sm:table-cell whitespace-nowrap tabular-nums">
        {changedAt.format(file.lastModified)}
      </TableCell>
      <TableCell className="text-right">{menu}</TableCell>
    </TableRow>
  );
}
