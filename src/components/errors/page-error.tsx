"use client";

import { useEffect } from "react";

import { Button } from "@/components/ui/button";

/** Set once a page has reloaded itself for a new version, so a broken page can't loop. */
const RELOADED = "takewon-reloaded-for-update";

/** A page asked for a piece of the app that a newer version has replaced. */
export function isStaleVersion(error: Error) {
  return /ChunkLoadError|Loading chunk|Failed to fetch dynamically imported module|Importing a module script failed/i.test(
    `${error.name} ${error.message}`,
  );
}

/**
 * What shows when a page breaks. An app added to the Home Screen has no address bar and
 * no pull to refresh, so this always offers a way back: try the page again, or reload.
 * After a new version goes out, an open page reloads itself once to pick it up.
 */
export function PageError({ error, reset }: { error: Error; reset: () => void }) {
  useEffect(() => {
    if (!isStaleVersion(error)) return;
    try {
      if (sessionStorage.getItem(RELOADED)) return;
      sessionStorage.setItem(RELOADED, "1");
    } catch {
      return;
    }
    window.location.reload();
  }, [error]);

  return (
    <div
      role="alert"
      className="mx-auto flex max-w-sm flex-col items-center gap-3 px-4 py-16 text-center"
    >
      <h1 className="text-lg font-semibold">This page didn&apos;t load</h1>
      <p className="text-muted-foreground text-sm">
        {isStaleVersion(error)
          ? "A new version is out. Reload to get it."
          : "Something went wrong on our side. Try again, or reload the app."}
      </p>
      <div className="flex flex-wrap justify-center gap-2">
        <Button onClick={reset}>Try again</Button>
        <Button variant="outline" onClick={() => window.location.reload()}>
          Reload
        </Button>
      </div>
    </div>
  );
}
