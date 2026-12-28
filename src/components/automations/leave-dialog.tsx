"use client";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

/**
 * Asked when someone leaves the editor with changes they have not saved: save them and go,
 * go without them, or stay. Saving goes to the draft when the automation is on, so the
 * live version keeps running either way.
 */
export function LeaveDialog({
  open,
  drafting,
  busy,
  onStay,
  onDiscard,
  onSave,
}: {
  open: boolean;
  drafting: boolean;
  busy: boolean;
  onStay: () => void;
  onDiscard: () => void;
  onSave: () => void;
}) {
  return (
    <AlertDialog open={open} onOpenChange={(next) => !next && onStay()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Save your changes?</AlertDialogTitle>
          <AlertDialogDescription>
            {drafting
              ? "This automation has changes you have not saved. Save them as a draft before you leave; the live version keeps running until you publish."
              : "This automation has changes you have not saved. They are lost if you leave without saving."}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>Keep editing</AlertDialogCancel>
          <AlertDialogAction variant="outline" disabled={busy} onClick={onDiscard}>
            Leave without saving
          </AlertDialogAction>
          <AlertDialogAction
            disabled={busy}
            onClick={(event) => {
              // Stays open while saving; it closes when the page changes.
              event.preventDefault();
              onSave();
            }}
          >
            {drafting ? "Save draft and leave" : "Save and leave"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
