import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import { type AutomationDraft, canonical, triggersOf } from "@takewon/automation-core";
import { TRIGGER_LABELS } from "@/lib/automations";
import { useMutation } from "convex/react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";

import { errorMessage } from "@/lib/catalog";

import { type TriggerSet } from "./editor-triggers";
import type { Loaded } from "./use-automation-editor";
import { TRIGGER_ID } from "./node-look";

/** What the editor's Save, Publish, Discard, the on/off switch and Run now do. */
export function useEditorActions({
  automation,
  draft,
  dirty,
  hasDraft,
  savedJson,
  setSavedJson,
  show,
  several,
  triggers,
}: {
  automation: Loaded;
  draft: AutomationDraft;
  dirty: boolean;
  hasDraft: boolean;
  savedJson: string;
  setSavedJson: (json: string) => void;
  show: (next: AutomationDraft) => void;
  several: boolean;
  triggers: TriggerSet;
}) {
  const router = useRouter();
  const save = useMutation(api.automations.automations.save);
  const setEnabled = useMutation(api.automations.automations.setEnabled);
  const runNow = useMutation(api.automations.automations.runNow);
  const publish = useMutation(api.automations.automations.publish);
  const discardDraft = useMutation(api.automations.automations.discardDraft);
  const [busy, setBusy] = useState(false);

  async function persist(quiet = false): Promise<boolean> {
    if (!dirty) return true;
    try {
      const result = await save({ automationId: automation._id, ...draft });
      setSavedJson(canonical(draft));
      if (quiet) return true;
      if (result.links) {
        // A loop or a deleted automation shows nowhere on this canvas, so it is said here.
        toast.warning(
          result.draft ? "Draft saved, but it cannot run yet" : "Saved, but it cannot run yet",
          {
            description: result.links,
          },
        );
      } else if (result.draft) {
        toast.success(
          automation.enabled
            ? "Draft saved. The live version keeps running until you publish."
            : "Draft saved.",
        );
      } else if (automation.enabled && !result.enabled) {
        toast.warning(`Saved and switched off. ${result.problem ?? ""}`);
      } else {
        toast.success("Saved");
      }
      return true;
    } catch (caught) {
      toast.error(errorMessage(caught, "The automation could not be saved. Try again."));
      return false;
    }
  }

  async function withBusy(work: () => Promise<void>) {
    setBusy(true);
    try {
      await work();
    } finally {
      setBusy(false);
    }
  }

  const onSave = () => withBusy(async () => void (await persist()));
  /** Saves, then does `after` only if the save went through. */
  const onSaveThen = (after: () => void) =>
    withBusy(async () => {
      if (await persist()) after();
    });

  const onPublish = () =>
    withBusy(async () => {
      if (!(await persist(true))) return;
      try {
        await publish({ automationId: automation._id });
        toast.success(automation.enabled ? "Published. This version is live now." : "Published.");
      } catch (caught) {
        toast.error(errorMessage(caught, "The draft could not be published."));
      }
    });

  const onDiscard = () =>
    withBusy(async () => {
      // Unsaved work goes too: back to what was last saved, then the saved draft is dropped
      // and the live version arrives from the server. Undo brings the changes back.
      if (dirty) show(JSON.parse(savedJson) as AutomationDraft);
      try {
        await discardDraft({ automationId: automation._id });
        toast.success("Draft discarded. The canvas shows the live version.");
      } catch (caught) {
        toast.error(errorMessage(caught, "The draft could not be discarded."));
      }
    });

  const onToggle = (enabled: boolean) =>
    withBusy(async () => {
      if (!(await persist(true))) return;
      try {
        await setEnabled({ automationId: automation._id, enabled });
      } catch (caught) {
        toast.error(errorMessage(caught, "The automation could not be switched on."));
      }
    });

  // With several triggers, which one's steps Run now runs.
  const [runTrigger, setRunTrigger] = useState<string>(TRIGGER_ID);
  async function onRun(fileUrl?: string, uploadId?: Id<"uploads">) {
    if (!(await persist(true))) return;
    const triggerId = several && runTrigger !== TRIGGER_ID ? runTrigger : undefined;
    const runId = await runNow({
      automationId: automation._id,
      fileUrl,
      ...(uploadId ? { uploadId } : {}),
      ...(triggerId && triggersOf(triggers).some((each) => each.id === triggerId)
        ? { triggerId }
        : {}),
    });
    router.push(`/automations/${automation._id}/runs/${runId}`, {
      transitionTypes: ["nav-forward"],
    });
  }

  // Run now starts by itself on a dropped file when the trigger being tried takes uploads.
  const startsOnUpload =
    automation.enabled &&
    !dirty &&
    !hasDraft &&
    (triggersOf(triggers).find((each) => each.id === runTrigger) ?? triggersOf(triggers)[0]).trigger
      .kind === "upload";
  // With several triggers, Run now asks which one to try.
  const runChoice = several
    ? {
        triggers: triggersOf(triggers).map((each, index) => ({
          id: each.id,
          label: `Trigger ${index + 1}: ${TRIGGER_LABELS[each.trigger.kind]}`,
        })),
        triggerId: runTrigger,
        onTriggerChange: setRunTrigger,
      }
    : {};

  return {
    busy,
    onSave,
    onSaveThen,
    onPublish,
    onDiscard,
    onToggle,
    onRun,
    startsOnUpload,
    runChoice,
  };
}
