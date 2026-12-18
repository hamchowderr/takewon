"use client";

import { api } from "@convex/_generated/api";
import { useMutation } from "convex/react";
import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { errorMessage } from "@/lib/catalog";

/** What the page says when Discord sends the person back. */
const RESULTS: Record<string, string> = {
  beta: "You're connected. Discord now gives you the Beta Tester role in the takewon server. You can close this page and go back to Discord.",
  not_beta:
    "You're connected, but this account isn't in the beta yet, so Discord won't give you the Beta Tester role. Use the account your beta invite went to.",
  cancelled: "You cancelled on Discord. Nothing was connected.",
  expired: "That took too long. Start again.",
  refused: "Discord didn't accept that. Start again.",
  not_ready: "Discord isn't set up here yet.",
  unreachable: "We couldn't reach Discord. Start again in a minute.",
};

/**
 * Where Discord's Linked Roles send someone. They are signed in here, so this only has
 * to open Discord's own sign-in; Discord sends them back with the result in ?discord=.
 */
export function LinkedRoleStart() {
  const result = useSearchParams().get("discord");
  const start = useMutation(api.integrations.discordLinkedRole.start);
  const [problem, setProblem] = useState<string | null>(null);
  const started = useRef(false);

  const go = async () => {
    setProblem(null);
    try {
      window.location.assign(await start({}));
    } catch (error) {
      setProblem(errorMessage(error, "That did not work. Try again."));
    }
  };

  useEffect(() => {
    if (result || started.current) return;
    started.current = true;
    void go();
    // Once, when there is no result to show yet.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [result]);

  const said = result ? (RESULTS[result] ?? RESULTS.refused) : problem;
  const again = result ? result !== "beta" && result !== "not_ready" : Boolean(problem);

  return (
    <div className="mx-auto flex max-w-md flex-col items-start gap-3 px-6 py-16">
      <h1 className="text-lg font-semibold">Connect takewon to Discord</h1>
      {said ? (
        <>
          <p
            className="text-sm text-muted-foreground"
            role={result === "beta" ? "status" : "alert"}
          >
            {said}
          </p>
          {again ? (
            <Button onClick={() => void go()} variant="outline">
              Start again
            </Button>
          ) : null}
        </>
      ) : (
        <p className="text-sm text-muted-foreground">
          Taking you to Discord to confirm it&apos;s you, then back here.
        </p>
      )}
    </div>
  );
}
