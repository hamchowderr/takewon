"use client";

import { nameProblem } from "@takewon/automation-core";
import { type FormEvent, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";

/** A small dialog that asks for one name: a new folder's, or a new one for a file. */
export function NameDialog({
  title,
  description,
  action,
  startWith,
  keepEnding,
  onSubmit,
  onClose,
}: {
  title: string;
  description: string;
  action: string;
  startWith: string;
  // A file's ending (".mp4"), put back when the new name is typed without one.
  keepEnding?: string;
  onSubmit: (name: string) => void;
  onClose: () => void;
}) {
  const [name, setName] = useState(startWith);
  const field = useRef<HTMLInputElement>(null);
  const addsEnding = Boolean(keepEnding && name.trim() && !name.includes("."));
  const full = addsEnding ? `${name.trim()}${keepEnding}` : name.trim();
  const problem = nameProblem(full);
  const unchanged = full === startWith;

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!problem && !unchanged) onSubmit(full);
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        onOpenAutoFocus={(event) => {
          // Select the name without its ending, so typing replaces "clip" and keeps ".mp4".
          const input = field.current;
          if (!input) return;
          event.preventDefault();
          input.focus();
          const dot = startWith.lastIndexOf(".");
          const end = dot > 0 ? dot : startWith.length;
          input.setSelectionRange(0, end);
          // The menu this opened from hands focus back a moment later, which selects
          // everything again.
          requestAnimationFrame(() => input.setSelectionRange(0, end));
        }}
      >
        <form onSubmit={submit} className="contents">
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription>{description}</DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-1.5">
            <Input
              ref={field}
              value={name}
              onChange={(event) => setName(event.target.value)}
              aria-label="Name"
              aria-invalid={name !== "" && problem !== null}
              autoComplete="off"
              spellCheck={false}
            />
            {name !== "" && problem ? (
              <p className="text-destructive text-xs">{problem}</p>
            ) : addsEnding ? (
              <p className="text-muted-foreground text-xs">Saved as {full}</p>
            ) : null}
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={problem !== null || unchanged}>
              {action}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
