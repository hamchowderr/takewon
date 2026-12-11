"use client";

import { statusLabel, type ReviewStatus } from "@takewon/review-core";
import { Check, EllipsisVertical, RotateCcw, Trash2, Undo2 } from "lucide-react";
import { useState } from "react";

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
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";

/** Ask for changes or approve; approving with comments still open asks first. */
export function DecisionButtons({
  narrow,
  busy,
  stillOpen,
  onAskChanges,
  onApprove,
}: {
  narrow: boolean;
  busy: boolean;
  stillOpen: number;
  onAskChanges: () => void;
  onApprove: () => void;
}) {
  const [confirming, setConfirming] = useState(false);
  return (
    <div
      className={cn("flex items-center gap-2", narrow && "grid grid-cols-2")}
      data-tour-step-id="tour-review-decide"
    >
      <Button
        variant="outline"
        size={narrow ? "lg" : "sm"}
        className={cn(narrow && "h-11")}
        disabled={busy}
        onClick={onAskChanges}
      >
        <Undo2 />
        Ask for changes
      </Button>
      <Button
        size={narrow ? "lg" : "sm"}
        className={cn(narrow && "h-11")}
        disabled={busy}
        onClick={() => (stillOpen > 0 ? setConfirming(true) : onApprove())}
      >
        <Check />
        Approve
      </Button>
      <AlertDialog open={confirming} onOpenChange={setConfirming}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              Approve with {stillOpen} {stillOpen === 1 ? "comment" : "comments"} still open?
            </AlertDialogTitle>
            <AlertDialogDescription>
              The open {stillOpen === 1 ? "comment stays" : "comments stay"} in the room, and you
              can still resolve {stillOpen === 1 ? "it" : "them"} after approving.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep reviewing</AlertDialogCancel>
            <AlertDialogAction onClick={() => void onApprove()}>Approve anyway</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

export function RunNote({ narrow }: { narrow: boolean }) {
  return (
    <p
      className={cn(
        "text-muted-foreground",
        narrow ? "text-xs" : "bg-muted/60 rounded-lg px-3 py-2 text-sm",
      )}
    >
      An automation is paused on this review. Approving sends these files on to its next step;
      asking for changes stops the run.
    </p>
  );
}

export function StatusBadge({
  status,
  decider,
  stillOpen,
}: {
  status: ReviewStatus;
  decider?: string;
  stillOpen: number;
}) {
  return (
    <Badge variant={status === "approved" ? "default" : "destructive"}>
      {status === "approved" && <Check />}
      {statusLabel(status)}
      {decider ? ` by ${decider}` : ""}
      {stillOpen > 0 && ` · ${stillOpen} open`}
    </Badge>
  );
}

export function RoomMenu({
  reopenable,
  narrow,
  onReopen,
  onDelete,
}: {
  reopenable: boolean;
  narrow: boolean;
  onReopen: () => void;
  onDelete: () => void;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size={narrow ? "icon" : "icon-sm"} aria-label="More">
          <EllipsisVertical />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {reopenable && (
          <DropdownMenuItem onSelect={onReopen}>
            <RotateCcw />
            Put back in review
          </DropdownMenuItem>
        )}
        <DropdownMenuItem variant="destructive" onSelect={onDelete}>
          <Trash2 />
          Delete review
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
