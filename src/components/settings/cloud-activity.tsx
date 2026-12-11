"use client";

import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { errorMessage } from "@/lib/catalog";

/** What came in from a cloud drive and what automations sent to it, for Settings. */

const IMPORT_TEXT = {
  importing: "Coming In",
  done: "In the Library",
  failed: "Did Not Come In",
  duplicate: "Already in the Library",
} as const;

type ImportRow = {
  _id: string;
  name: string;
  /** Where it came from, after the name, e.g. its folder. */
  where?: string;
  status: keyof typeof IMPORT_TEXT;
  error: string | null;
};

/** What came in from a cloud drive lately, and why anything did not. */
export function ImportList({ service, imports }: { service: string; imports: ImportRow[] }) {
  return (
    <section className="flex flex-col gap-3" aria-label={`Brought in from ${service}`}>
      <p className="text-sm font-medium">Brought in from {service}</p>
      <ul className="flex flex-col gap-2 text-sm">
        {imports.map((one) => (
          <li key={one._id} className="flex flex-col gap-0.5">
            <span className="flex items-center justify-between gap-3">
              <span className="min-w-0 truncate">
                <span className="font-medium">{one.name}</span>
                {one.where && <span className="text-muted-foreground"> · {one.where}</span>}
              </span>
              <span
                className={
                  one.status === "failed"
                    ? "text-destructive shrink-0"
                    : "text-muted-foreground shrink-0"
                }
              >
                {one.status === "done" ? (
                  <Link href="/library" className="underline-offset-4 hover:underline">
                    {IMPORT_TEXT.done}
                  </Link>
                ) : (
                  IMPORT_TEXT[one.status]
                )}
              </span>
            </span>
            {one.status === "failed" && one.error && (
              <span className="text-muted-foreground">{one.error}</span>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

type SendRow<Id extends string = string> = {
  _id: Id;
  name: string;
  /** What sent it and where to, after the name. */
  detail: string;
  size: number;
  offset: number;
  status: "sending" | "done" | "failed";
  error: string | null;
  /** The sent file in the drive, when the drive gives a link. */
  webUrl?: string | null;
};

/** Finished files automations sent to a cloud drive lately; a failed one can go again. */
export function SendList<Id extends string>({
  service,
  sends,
  sendAgain,
}: {
  service: string;
  sends: SendRow<Id>[];
  sendAgain: (sendId: Id) => Promise<unknown>;
}) {
  const [busy, setBusy] = useState<Id | null>(null);

  async function again(sendId: Id) {
    setBusy(sendId);
    try {
      await sendAgain(sendId);
    } catch (caught) {
      toast.error(errorMessage(caught, "That file could not be sent again."));
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="flex flex-col gap-3" aria-label={`Sent to ${service}`}>
      <p className="text-sm font-medium">Sent to {service}</p>
      <ul className="flex flex-col gap-2 text-sm">
        {sends.map((one) => (
          <li key={one._id} className="flex flex-col gap-0.5">
            <span className="flex items-center justify-between gap-3">
              <span className="min-w-0 truncate">
                <span className="font-medium">{one.name}</span>
                <span className="text-muted-foreground"> · {one.detail}</span>
              </span>
              {one.status === "failed" ? (
                <Button
                  size="sm"
                  variant="ghost"
                  className="shrink-0"
                  disabled={busy !== null}
                  onClick={() => void again(one._id)}
                >
                  Send Again
                </Button>
              ) : (
                <SendState send={one} service={service} />
              )}
            </span>
            {one.status === "failed" && one.error && (
              <span className="text-muted-foreground">{one.error}</span>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

function SendState({ send, service }: { send: SendRow; service: string }) {
  if (send.status === "done" && send.webUrl) {
    return (
      <a
        href={send.webUrl}
        target="_blank"
        rel="noreferrer"
        className="text-muted-foreground shrink-0 underline-offset-4 hover:underline"
      >
        Open in {service}
      </a>
    );
  }
  return (
    <span className="text-muted-foreground shrink-0 tabular-nums">
      {send.status === "done"
        ? "Sent"
        : send.size > 0
          ? `Sending ${Math.floor((send.offset / send.size) * 100)}%`
          : "Sending"}
    </span>
  );
}
