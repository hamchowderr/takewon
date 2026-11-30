"use client";

import { useEffect } from "react";

/**
 * Registers the service worker (public/sw.js), which shows a short "You're offline" page
 * when a page is opened with no connection, the way an installed app would. Only in a
 * production build: in development it would get in the way of reloading.
 */
export function OfflinePage() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
    navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" }).catch(() => {
      // Without it the app works the same; only the offline page is missing.
    });
  }, []);
  return null;
}
