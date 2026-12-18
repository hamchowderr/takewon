"use client";

import { useEffect } from "react";
import { toast } from "sonner";

/** What Settings says for each result a service sends someone back with. */
export type SignInResults = Record<string, { ok: boolean; text: string }>;

/**
 * Coming back from a service's sign-in: says how it went once, from the result in the
 * address (`?<param>=<result>`), then takes it out of the address. An unknown result is
 * said as `refused`.
 */
export function useSignInResult(param: string, results: SignInResults) {
  useEffect(() => {
    const url = new URL(window.location.href);
    const result = url.searchParams.get(param);
    if (!result) return;
    const said = results[result] ?? results.refused;
    if (said.ok) toast.success(said.text);
    else toast.error(said.text);
    url.searchParams.delete(param);
    window.history.replaceState(null, "", url.toString());
  }, [param, results]);
}
