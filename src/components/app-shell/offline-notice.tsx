"use client";

import { WifiOff } from "lucide-react";
import { useSyncExternalStore } from "react";

function subscribe(change: () => void) {
  window.addEventListener("online", change);
  window.addEventListener("offline", change);
  return () => {
    window.removeEventListener("online", change);
    window.removeEventListener("offline", change);
  };
}

/** Whether the device has lost its connection. */
export function useOffline() {
  return useSyncExternalStore(
    subscribe,
    () => !navigator.onLine,
    () => false,
  );
}

/**
 * A line under the top bar while the phone or computer has no connection, so nobody
 * wonders why nothing updates. It takes its own room; it never covers the page.
 */
export function OfflineNotice() {
  const offline = useOffline();
  if (!offline) return null;
  return (
    <p
      role="status"
      className="bg-muted text-muted-foreground mx-4 mb-3 flex items-center gap-2 rounded-lg px-3 py-2 text-sm"
    >
      <WifiOff className="size-4 shrink-0" aria-hidden="true" />
      You&apos;re offline. What you see may be out of date until the connection is back.
    </p>
  );
}
