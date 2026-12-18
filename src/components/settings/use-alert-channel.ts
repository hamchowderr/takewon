"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";

import { errorMessage } from "@/lib/catalog";

/** The "Not posted" choice in an alert channel picker. */
export const NONE = "none";

/**
 * The channel a chat app posts review activity or alerts to: lists the channels the app
 * can post in (again whenever `refresh` changes), and saves the one picked. `said` is the
 * toast for a channel picked and for none.
 */
export function useAlertChannel<C>({
  canEdit,
  organizationId,
  list,
  save,
  said,
  refresh = "",
}: {
  canEdit: boolean;
  organizationId: string;
  list: (args: { organizationId: string }) => Promise<C[] | null>;
  save: (args: {
    organizationId: string;
    channelId: string | null;
  }) => Promise<{ ok: true } | { ok: false; detail: string }>;
  said: { picked: string; none: string };
  refresh?: string;
}) {
  const [channels, setChannels] = useState<C[] | null | "failed">(null);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    if (!canEdit) return;
    let live = true;
    list({ organizationId })
      .then((found) => live && setChannels(found ?? "failed"))
      .catch(() => live && setChannels("failed"));
    return () => {
      live = false;
    };
  }, [canEdit, list, organizationId, refresh]);

  async function pick(value: string) {
    setProblem(null);
    setSaving(true);
    try {
      const result = await save({ organizationId, channelId: value === NONE ? null : value });
      if (result.ok) toast.success(value === NONE ? said.none : said.picked);
      else setProblem(result.detail);
    } catch (caught) {
      setProblem(errorMessage(caught, "That could not be saved. Try again."));
    } finally {
      setSaving(false);
    }
  }

  return { channels, saving, problem, pick };
}
