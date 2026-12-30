"use client";

import { useEffect } from "react";
import { toast } from "sonner";

/** What Settings says for each result a service sends someone back with. */
export type SignInResults = Record<string, { ok: boolean; text: string }>;

/**
 * Coming back from a service's sign-in: says how it went once, from the result in the
 * address (`?<param>=<result>`), then takes it out of the address. An unknown result is
 * said as `refused`. For an account linked through Better Auth (`linked`), `attach` puts it
 * on the team first and gives the result to say.
 */
export function useSignInResult(
  param: string,
  results: SignInResults,
  attach?: () => Promise<string>,
) {
  useEffect(() => {
    const url = new URL(window.location.href);
    const result = url.searchParams.get(param);
    if (!result) return;
    url.searchParams.delete(param);
    url.searchParams.delete("error");
    window.history.replaceState(null, "", url.toString());
    const say = (shown: string) => {
      const said = results[shown] ?? results.refused;
      if (said.ok) toast.success(said.text);
      else toast.error(said.text);
    };
    if (result === "linked" && attach) {
      attach().then(say, () => say("unreachable"));
    } else {
      say(result);
    }
  }, [param, results, attach]);
}
