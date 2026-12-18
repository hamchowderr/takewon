"use client";

import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import { useMutation } from "convex/react";
import Link from "next/link";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { DropdownMenuItem, DropdownMenuSeparator } from "@/components/ui/dropdown-menu";
import { FolderRow, MetaLine } from "@/components/ui/item-list";
import { Input } from "@/components/ui/input";
import { errorMessage } from "@/lib/catalog";
import { dayAndTime, dayOf, exactly } from "@/lib/when";

import type { Folder } from "./automation-row";

export type FolderDialogState =
  | { mode: "new" }
  | { mode: "rename"; id: Id<"automationFolders">; name: string }
  | { mode: "delete"; id: Id<"automationFolders">; name: string; count: number };

/** One folder on the Automations list, with its menu. */
export function AutomationFolderRow({
  folder,
  onRename,
  onDelete,
}: {
  folder: Folder;
  onRename: () => void;
  onDelete: () => void;
}) {
  return (
    <FolderRow
      name={folder.name}
      href={`/automations?folder=${folder._id}`}
      openLabel={`${folder.name} folder`}
      meta={
        <MetaLine>
          {folder.count === 1 ? "1 automation" : `${folder.count} automations`}
          <span title={exactly(folder.updatedAt)}>Last updated {dayAndTime(folder.updatedAt)}</span>
          <span title={exactly(folder.createdAt)}>Created {dayOf(folder.createdAt)}</span>
        </MetaLine>
      }
      menuLabel={`More for the ${folder.name} folder`}
      menu={
        <>
          <DropdownMenuItem asChild>
            <Link href={`/automations?folder=${folder._id}`}>Open</Link>
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={onRename}>Rename</DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem variant="destructive" onSelect={onDelete}>
            Delete
          </DropdownMenuItem>
        </>
      }
    />
  );
}

/** Make, rename or delete a folder. The name typed is kept by the page. */
export function FolderDialog({
  organizationId,
  dialog,
  name,
  onName,
  onClose,
}: {
  organizationId: string;
  dialog: FolderDialogState | null;
  name: string;
  onName: (name: string) => void;
  onClose: () => void;
}) {
  return (
    <Dialog open={dialog !== null} onOpenChange={(next) => !next && onClose()}>
      <DialogContent>
        {dialog?.mode === "delete" ? (
          <DeleteFolder folder={dialog} onClose={onClose} />
        ) : (
          <FolderNameForm
            organizationId={organizationId}
            dialog={dialog}
            name={name}
            onName={onName}
            onClose={onClose}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

/** What deleting leaves behind: the automations in a folder go back to the main list. */
function leftBehind(count: number) {
  if (count === 0) return "It is empty.";
  return count === 1
    ? "The automation in it stays, back on the main list."
    : `The ${count} automations in it stay, back on the main list.`;
}

function DeleteFolder({
  folder,
  onClose,
}: {
  folder: Extract<FolderDialogState, { mode: "delete" }>;
  onClose: () => void;
}) {
  const removeFolder = useMutation(api.automations.automationFolders.remove);
  return (
    <>
      <DialogHeader>
        <DialogTitle>Delete the {folder.name} folder?</DialogTitle>
        <DialogDescription>{leftBehind(folder.count)}</DialogDescription>
      </DialogHeader>
      <DialogFooter>
        <Button variant="outline" onClick={() => onClose()}>
          Keep it
        </Button>
        <Button
          variant="destructive"
          onClick={async () => {
            try {
              await removeFolder({ folderId: folder.id });
              onClose();
            } catch (caught) {
              toast.error(errorMessage(caught, "The folder could not be deleted."));
            }
          }}
        >
          Delete folder
        </Button>
      </DialogFooter>
    </>
  );
}

/** Names a new folder, or renames one. Shown while closing too, so the dialog may be unset. */
function FolderNameForm({
  organizationId,
  dialog,
  name,
  onName,
  onClose,
}: {
  organizationId: string;
  dialog: Exclude<FolderDialogState, { mode: "delete" }> | null;
  name: string;
  onName: (name: string) => void;
  onClose: () => void;
}) {
  const createFolder = useMutation(api.automations.automationFolders.create);
  const renameFolder = useMutation(api.automations.automationFolders.rename);
  const renaming = dialog?.mode === "rename" ? dialog : null;
  return (
    <form
      className="contents"
      onSubmit={async (event) => {
        event.preventDefault();
        if (!dialog) return;
        try {
          await (renaming
            ? renameFolder({ folderId: renaming.id, name })
            : createFolder({ organizationId, name }));
          onClose();
        } catch (caught) {
          toast.error(errorMessage(caught, "The folder could not be saved."));
        }
      }}
    >
      <DialogHeader>
        <DialogTitle>{renaming ? `Rename ${renaming.name}` : "New folder"}</DialogTitle>
        <DialogDescription>
          Folders keep the list tidy. Moving an automation into one changes nothing about how it
          runs.
        </DialogDescription>
      </DialogHeader>
      <Input
        aria-label="Folder name"
        placeholder="Podcasts, Shorts, Ads"
        autoFocus
        maxLength={80}
        value={name}
        onChange={(event) => onName(event.target.value)}
      />
      <DialogFooter>
        <Button type="button" variant="outline" onClick={() => onClose()}>
          Cancel
        </Button>
        <Button type="submit" disabled={name.trim() === ""}>
          {renaming ? "Save" : "Create folder"}
        </Button>
      </DialogFooter>
    </form>
  );
}
