"use client";

import { useState } from "react";
import { toast } from "sonner";

import { errorMessage } from "@/lib/catalog";

/**
 * What an integration card's buttons share: one action at a time (`busy` names it), a
 * toast when it is done or fails, and opening the service's sign-in page.
 */
export function useCardActions() {
  const [busy, setBusy] = useState<string | null>(null);

  async function run(key: string, work: () => Promise<unknown>, done?: string) {
    setBusy(key);
    try {
      await work();
      if (done) toast.success(done);
    } catch (caught) {
      toast.error(errorMessage(caught, "That did not work. Try again."));
    } finally {
      setBusy(null);
    }
  }

  /** Goes to the address `start` returns; says `failed` when it could not get one. */
  async function openSignIn(key: string, start: () => Promise<string>, failed: string) {
    setBusy(key);
    try {
      window.location.assign(await start());
    } catch (caught) {
      toast.error(errorMessage(caught, failed));
      setBusy(null);
    }
  }

  return { busy, setBusy, run, openSignIn };
}
