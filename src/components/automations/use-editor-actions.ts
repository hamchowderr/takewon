import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import { type AutomationDraft, canonical, triggersOf } from "@takewon/automation-core";
import { switchedSentence, TRIGGER_LABELS } from "@/lib/automations";
import { useMutation } from "convex/react";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { toast } from "sonner";

import { errorMessage } from "@/lib/catalog";

import { type TriggerSet } from "./editor-triggers";
import type { Loaded } from "./use-automation-editor";
import { TRIGGER_ID } from "./node-look";
import { saveStatus, useAutosave } from "./use-autosave";

/**
 * What the editor's saving, Publish, Discard, the on/off switch and Run now do. Changes
 * save by themselves a moment after the last one, the way n8n's editor does: into the
 * draft while the automation is on, so nothing live changes until Publish.
 */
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
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  // The last "cannot run yet" said, so saving by itself does not say it again each time.
  const warned = useRef<string | null>(null);

  async function persist(): Promise<boolean> {
    if (!dirty) return true;
    setSaving(true);
    try {
      const result = await save({ automationId: automation._id, ...draft });
      setSavedJson(canonical(draft));
      setFailed(false);
      warned.current = sayWhatSavingChanged(result, automation.enabled, warned.current);
      return true;
    } catch (caught) {
      setFailed(true);
      toast.error(
        errorMessage(
          caught,
          "Your changes could not be saved. They are tried again on your next change.",
        ),
      );
      return false;
    } finally {
      setSaving(false);
    }
  }

  useAutosave({ changeKey: canonical(draft), dirty, saving, persist });
  const status = saveStatus({ dirty, saving, failed, hasDraft });

  async function withBusy(work: () => Promise<void>) {
    setBusy(true);
    try {
      await work();
    } finally {
      setBusy(false);
    }
  }

  /** Saves straight away instead of waiting: Enter in the name, or trying again. */
  const onSaveNow = () => void persist();

  const onPublish = () =>
    withBusy(async () => {
      if (!(await persist())) return;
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
      if (!(await persist())) return;
      try {
        await setEnabled({ automationId: automation._id, enabled });
        toast.success(switchedSentence(automation.name, automation.trigger, enabled));
      } catch (caught) {
        toast.error(errorMessage(caught, "The automation could not be switched on."));
      }
    });

  // With several triggers, which one's steps Run now runs.
  const [runTrigger, setRunTrigger] = useState<string>(TRIGGER_ID);
  async function onRun(fileUrl?: string, uploadId?: Id<"uploads">) {
    if (!(await persist())) return;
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
    saving,
    status,
    onSaveNow,
    onPublish,
    onDiscard,
    onToggle,
    onRun,
    startsOnUpload,
    runChoice,
  };
}

/**
 * A loop or a deleted automation shows nowhere on the canvas, so saving says it, once per
 * message; so does a save that switched a live automation off. Returns what was said.
 */
function sayWhatSavingChanged(
  result: { links?: string | null; draft?: boolean; enabled: boolean; problem?: string | null },
  wasEnabled: boolean,
  warnedBefore: string | null,
): string | null {
  const warning = result.links ?? null;
  if (warning && warning !== warnedBefore) {
    toast.warning(
      result.draft ? "Draft saved, but it cannot run yet" : "Saved, but it cannot run yet",
      { description: warning },
    );
  } else if (wasEnabled && !result.enabled) {
    toast.warning(`Saved and switched off. ${result.problem ?? ""}`);
  }
  return warning;
}
