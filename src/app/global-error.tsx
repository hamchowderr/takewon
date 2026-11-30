"use client";

import "./globals.css";
import { PageError } from "@/components/errors/page-error";

/** When even the outer frame breaks, the app still offers a way back. */
export default function GlobalError({ error, reset }: { error: Error; reset: () => void }) {
  return (
    <html lang="en">
      <body className="bg-background text-foreground min-h-full font-sans antialiased">
        <PageError error={error} reset={reset} />
      </body>
    </html>
  );
}
