"use client";

import { CircleAlert } from "lucide-react";

import { Button } from "@/components/ui/button";
import type { FailedUpload } from "@/lib/send-file";

/**
 * Files that did not upload, each with the reason, kept until the person sends it again
 * or dismisses it, so a refused upload never just disappears.
 */
export function FailedUploads({
  failed,
  onRetry,
  onDismiss,
}: {
  failed: FailedUpload[];
  onRetry: (upload: FailedUpload) => void;
  onDismiss: (upload: FailedUpload) => void;
}) {
  if (failed.length === 0) return null;
  return (
    <section aria-label="Uploads that failed" className="flex flex-col gap-2">
      {failed.map((upload) => (
        <div
          key={upload.key}
          role="alert"
          className="flex flex-wrap items-center gap-3 rounded-lg bg-destructive/10 px-4 py-3 text-sm"
        >
          <CircleAlert aria-hidden className="text-destructive size-4 shrink-0" />
          <span className="min-w-0 flex-1">
            <span className="font-medium">{upload.file.name} couldn&apos;t upload.</span>{" "}
            <span className="text-muted-foreground">{upload.reason}</span>
          </span>
          <Button size="sm" onClick={() => onRetry(upload)}>
            Try again
          </Button>
          <Button
            size="sm"
            variant="ghost"
            aria-label={`Dismiss ${upload.file.name}`}
            onClick={() => onDismiss(upload)}
          >
            Dismiss
          </Button>
        </div>
      ))}
    </section>
  );
}
