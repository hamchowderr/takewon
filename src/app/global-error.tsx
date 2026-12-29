"use client";

import "./globals.css";
import { useEffect } from "react";
import { PageError } from "@/components/errors/page-error";
import { captureException } from "@/lib/analytics";

/** When even the outer frame breaks, the app still offers a way back. */
export default function GlobalError({ error, reset }: { error: Error; reset: () => void }) {
  useEffect(() => {
    captureException(error);
  }, [error]);

  return (
    <html lang="en">
      <body className="bg-background text-foreground min-h-full font-sans antialiased">
        <PageError error={error} reset={reset} />
      </body>
    </html>
  );
}
