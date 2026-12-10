"use client";

import { folderTrail, isFolderKey } from "@takewon/automation-core";
import { ChevronRight, HardDrive } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Progress } from "@/components/ui/progress";

import { describe, TOP_NAME } from "./files-entries";

/** The folders down to this one; each opens on a click and takes rows dropped onto it. */
export function FolderPath({
  prefix,
  onOpen,
  dropTarget,
}: {
  prefix: string;
  onOpen: (folder: string) => void;
  dropTarget: (folder: string) => object;
}) {
  const trail = folderTrail(prefix);
  return (
    <nav aria-label="Folder" className="flex min-w-0 flex-wrap items-center gap-1 text-sm">
      <button
        type="button"
        aria-current={prefix === "" ? "page" : undefined}
        className="hover:bg-muted data-[drop=true]:bg-accent data-[drop=true]:ring-primary flex items-center gap-1.5 rounded-md px-1.5 py-1 font-medium pointer-coarse:min-h-10 data-[drop=true]:ring-2"
        onClick={() => onOpen("")}
        {...dropTarget("")}
      >
        <HardDrive className="size-4" aria-hidden="true" />
        {TOP_NAME}
      </button>
      {trail.map((folder, index) => (
        <span key={folder.prefix} className="flex min-w-0 items-center gap-1">
          <ChevronRight className="text-muted-foreground size-3.5 shrink-0" aria-hidden="true" />
          <button
            type="button"
            aria-current={index === trail.length - 1 ? "page" : undefined}
            className="hover:bg-muted data-[drop=true]:bg-accent data-[drop=true]:ring-primary aria-[current=page]:text-foreground text-muted-foreground max-w-48 truncate rounded-md px-1.5 py-1 font-medium pointer-coarse:min-h-10 data-[drop=true]:ring-2"
            onClick={() => onOpen(folder.prefix)}
            {...dropTarget(folder.prefix)}
          >
            {folder.name}
          </button>
        </span>
      ))}
    </nav>
  );
}

/** Each file still uploading, with how far it has got. */
export function UploadProgress({
  active,
}: {
  active: [string, { name: string; percent: number }][];
}) {
  if (active.length === 0) return null;
  return (
    <ul className="flex flex-col gap-3" aria-live="polite">
      {active.map(([id, file]) => (
        <li key={id} className="flex flex-col gap-1.5 rounded-lg bg-surface p-3">
          <div className="flex items-center justify-between gap-3 text-sm">
            <span className="truncate font-medium">{file.name}</span>
            <span className="text-muted-foreground tabular-nums">{file.percent}%</span>
          </div>
          <Progress value={file.percent} aria-label={`Uploading ${file.name}`} />
        </li>
      ))}
    </ul>
  );
}

/** Asks before deleting files or folders for good. */
export function DeleteDialog({
  keys,
  onCancel,
  onDelete,
}: {
  keys: string[];
  onCancel: () => void;
  onDelete: () => void;
}) {
  return (
    <Dialog open onOpenChange={(open) => !open && onCancel()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Delete {describe(keys)}?</DialogTitle>
          <DialogDescription>
            {keys.some(isFolderKey)
              ? "This removes it from your storage for good, with everything inside the folder. It cannot be undone."
              : "This removes it from your storage for good. It cannot be undone."}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" onClick={onCancel}>
            Cancel
          </Button>
          <Button variant="destructive" onClick={onDelete}>
            Delete
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
