"use client";

import "./globals.css";
import posthog from "posthog-js";
import { useEffect } from "react";
import { PageError } from "@/components/errors/page-error";

/** When even the outer frame breaks, the app still offers a way back. */
export default function GlobalError({ error, reset }: { error: Error; reset: () => void }) {
  useEffect(() => {
    if (process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN && process.env.NEXT_PUBLIC_POSTHOG_HOST) {
      posthog.captureException(error);
    }
  }, [error]);

  return (
    <html lang="en">
      <body className="bg-background text-foreground min-h-full font-sans antialiased">
        <PageError error={error} reset={reset} />
      </body>
    </html>
  );
}
