"use client";

import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import { MAX_AUTOMATION_FILE_CHARS, parseAutomationFile } from "@takewon/automation-core";
import { useMutation } from "convex/react";
import { FileUp } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef } from "react";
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
import { errorMessage } from "@/lib/catalog";

/** Asks before deleting an automation. */
export function RemoveAutomationDialog({
  removing,
  onClose,
}: {
  removing: { id: Id<"automations">; name: string } | null;
  onClose: () => void;
}) {
  const remove = useMutation(api.automations.automations.remove);
  return (
    <Dialog open={removing !== null} onOpenChange={(next) => !next && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Delete {removing?.name}?</DialogTitle>
          <DialogDescription>
            It stops running and cannot be brought back. Files it has already made are kept.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" onClick={() => onClose()}>
            Keep it
          </Button>
          <Button
            variant="destructive"
            onClick={async () => {
              if (removing) await remove({ automationId: removing.id });
              onClose();
            }}
          >
            Delete
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** The Import button: reads a file someone exported and opens the automation it holds, switched off. */
export function ImportAutomation({
  organizationId,
  disabled,
  onBusy,
}: {
  organizationId: string;
  disabled: boolean;
  onBusy: (busy: boolean) => void;
}) {
  const router = useRouter();
  const importFile = useMutation(api.automations.automations.importFile);
  const picker = useRef<HTMLInputElement>(null);

  /** Reads a file someone exported and opens the automation it holds, switched off. */
  async function onImport(file: File | undefined) {
    if (!file) return;
    onBusy(true);
    try {
      if (file.size > MAX_AUTOMATION_FILE_CHARS) {
        toast.error("This file is too large to be an automation.");
        return;
      }
      // Checked here first so a wrong file is turned away straight off; the server checks again.
      const read = parseAutomationFile(await file.text());
      if (!read.ok) {
        toast.error(read.message);
        return;
      }
      const { automationId, notes } = await importFile({
        organizationId,
        file: JSON.parse(await file.text()),
      });
      toast.success(`Imported ${read.draft.name}. It is switched off until you turn it on.`, {
        description: notes.join(" ") || undefined,
        duration: notes.length > 0 ? 12_000 : undefined,
      });
      router.push(`/automations/${automationId}`, { transitionTypes: ["nav-forward"] });
    } catch (caught) {
      toast.error(errorMessage(caught, "The file could not be imported. Try again."));
    } finally {
      onBusy(false);
      if (picker.current) picker.current.value = "";
    }
  }

  return (
    <>
      <input
        ref={picker}
        type="file"
        accept=".json,application/json"
        className="sr-only"
        tabIndex={-1}
        aria-label="Automation file to import"
        onChange={(event) => void onImport(event.target.files?.[0])}
      />
      <Button
        size="sm"
        variant="outline"
        disabled={disabled}
        onClick={() => picker.current?.click()}
      >
        <FileUp />
        Import
      </Button>
    </>
  );
}
