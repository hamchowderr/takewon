"use client";

import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import { useAction, useMutation, useQuery } from "convex/react";
import { Check, UploadCloud } from "lucide-react";
import { type DragEvent, useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import { useWakeLock } from "@/hooks/use-wake-lock";
import { errorMessage, formatBytes } from "@/lib/catalog";
import { sendStartedUpload } from "@/lib/send-file";
import { cn } from "@/lib/utils";

/**
 * # The chat apps' upload page
 *
 * The agent sends this page in Slack, Discord, Telegram or Teams when someone wants to
 * give it a video. It opens inside the chat app where the app allows it (a Telegram Mini
 * App, Slack's Work Object panel, a Teams dialog) and in the browser elsewhere. Files go
 * from the device straight to the team's bucket, in parts when big, exactly like an
 * upload in the app, so a chat app's file limits never apply. The link is the key: it
 * works for one person on one team for an hour, and nobody signs in here.
 */

type Sending = { key: string; name: string; size: number; percent: number; error: string | null };

const APP_NAMES = {
  slack: "Slack",
  discord: "Discord",
  telegram: "Telegram",
  teams_chat: "Teams",
} as const;

const TELEGRAM_SCRIPT = "https://telegram.org/js/telegram-web-app.js";

/** Telegram's Mini App script, when the page opened inside Telegram. */
type TelegramWebApp = { ready: () => void; expand: () => void; close: () => void };
function telegramApp(): TelegramWebApp | null {
  const found = (globalThis as { Telegram?: { WebApp?: TelegramWebApp } }).Telegram?.WebApp;
  return found ?? null;
}

function minutesLeft(expiresAt: number, now: number): number {
  return Math.max(0, Math.ceil((expiresAt - now) / 60_000));
}

export function ChatUploadPage({ token }: { token: string }) {
  const about = useQuery(api.review.chatUploads.about, { token });
  const start = useAction(api.review.chatUploads.start);
  const signParts = useAction(api.review.chatUploads.signParts);
  const completeParts = useAction(api.review.chatUploads.completeParts);
  const cancel = useAction(api.review.chatUploads.cancel);
  const finish = useMutation(api.review.chatUploads.finish);

  const input = useRef<HTMLInputElement>(null);
  const [sending, setSending] = useState<Sending[]>([]);
  const [dragging, setDragging] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const busy = sending.some((one) => one.percent < 100 && !one.error);
  useWakeLock(busy);

  // Opened as a Telegram Mini App (Telegram adds tgWebApp… to the address): load
  // Telegram's script, say the page is ready and take the whole height.
  useEffect(() => {
    if (!window.location.hash.includes("tgWebApp")) return;
    const script = document.createElement("script");
    script.src = TELEGRAM_SCRIPT;
    script.onload = () => {
      const telegram = telegramApp();
      telegram?.ready();
      telegram?.expand();
    };
    document.head.appendChild(script);
  }, []);

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);

  // Leaving while a file is still going would stop it.
  useEffect(() => {
    if (!busy) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [busy]);

  function update(key: string, change: Partial<Sending>) {
    setSending((current) => current.map((one) => (one.key === key ? { ...one, ...change } : one)));
  }

  async function sendAll(files: File[]) {
    const queued = files.map((file, index) => ({
      key: `${Date.now()}-${index}-${file.name}`,
      name: file.name,
      size: file.size,
      percent: 0,
      error: null,
      file,
    }));
    setSending((current) => [
      ...current,
      ...queued.map(({ key, name, size, percent, error }) => ({ key, name, size, percent, error })),
    ]);
    for (const one of queued) {
      let uploadId: Id<"uploads"> | null = null;
      try {
        const started = await start({
          token,
          fileName: one.file.name,
          contentType: one.file.type,
          size: one.file.size,
        });
        uploadId = started.uploadId;
        const id = started.uploadId;
        await sendStartedUpload(started, one.file, (percent) => update(one.key, { percent }), {
          signParts: (args) => signParts({ token, uploadId: id, partNumbers: args.partNumbers }),
          completeParts: (args) => completeParts({ token, uploadId: id, parts: args.parts }),
          cancel: () => cancel({ token, uploadId: id }),
        });
        await finish({ token, uploadId: id });
        update(one.key, { percent: 100 });
      } catch (caught) {
        if (uploadId) await cancel({ token, uploadId }).catch(() => null);
        update(one.key, { error: errorMessage(caught, `${one.name} did not upload.`) });
      }
    }
  }

  function onDrop(event: DragEvent) {
    event.preventDefault();
    setDragging(false);
    if (event.dataTransfer.files.length > 0) void sendAll(Array.from(event.dataTransfer.files));
  }

  if (about === undefined) {
    return (
      <Shell>
        <Skeleton className="h-7 w-56" />
        <Skeleton className="h-40 w-full" />
      </Shell>
    );
  }
  if (about.state !== "open") {
    return (
      <Shell>
        <h1 className="text-xl font-semibold tracking-tight">This link has run out</h1>
        <p className="text-muted-foreground text-sm" data-chat-upload-gone>
          Upload links work for an hour. Ask the agent in your chat app for a new one.
        </p>
      </Shell>
    );
  }

  const sentEarlier = about.files.filter(
    (file) => !sending.some((one) => one.name === file.fileName),
  );
  const left = minutesLeft(about.expiresAt, now);

  return (
    <Shell>
      <div className="flex flex-col gap-1">
        <h1 className="text-xl font-semibold tracking-tight">Send files to {about.teamName}</h1>
        <p className="text-muted-foreground text-sm">
          They go straight to your team&apos;s storage and into the Library
          {about.personName ? ` as ${about.personName}'s uploads` : ""}. Any size works. Then the
          agent in {APP_NAMES[about.app]} can work on them.
        </p>
      </div>

      <div
        onDragOver={(event) => {
          event.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
        className={cn(
          "bg-muted/50 flex flex-col items-center justify-center gap-3 rounded-xl px-6 py-10 text-center transition-colors",
          dragging && "bg-muted",
        )}
      >
        <UploadCloud className="text-muted-foreground size-7" aria-hidden />
        <Button onClick={() => input.current?.click()}>Choose files</Button>
        <p className="text-muted-foreground text-xs">
          Or drop them here. This link works for {left} more {left === 1 ? "minute" : "minutes"}.
        </p>
        <input
          ref={input}
          type="file"
          multiple
          className="hidden"
          aria-label="Files to send"
          onChange={(event) => {
            const files = Array.from(event.target.files ?? []);
            event.target.value = "";
            if (files.length > 0) void sendAll(files);
          }}
        />
      </div>

      {(sending.length > 0 || sentEarlier.length > 0) && (
        <ul className="flex flex-col gap-3" aria-label="Files sent">
          {sending.map((one) => {
            const done = about.files.find((file) => file.fileName === one.name && file.ready);
            return (
              <li key={one.key} className="flex flex-col gap-1.5" data-chat-upload-file>
                <div className="flex items-center justify-between gap-3 text-sm">
                  <span className="truncate font-medium">{one.name}</span>
                  <span className="text-muted-foreground shrink-0 tabular-nums">
                    {one.error
                      ? "Not sent"
                      : one.percent >= 100
                        ? done?.shortId
                          ? `In the Library as ${done.shortId}`
                          : "Sent"
                        : `${one.percent}% of ${formatBytes(one.size)}`}
                  </span>
                </div>
                {one.error ? (
                  <p className="text-destructive text-xs">{one.error}</p>
                ) : one.percent < 100 ? (
                  <Progress value={one.percent} aria-label={`Sending ${one.name}`} />
                ) : null}
              </li>
            );
          })}
          {sentEarlier.map((file) => (
            <li
              key={file.uploadId}
              className="flex items-center justify-between gap-3 text-sm"
              data-chat-upload-file
            >
              <span className="truncate font-medium">{file.fileName}</span>
              <span className="text-muted-foreground flex shrink-0 items-center gap-1">
                {file.ready ? <Check className="size-3.5" aria-hidden /> : null}
                {file.ready
                  ? file.shortId
                    ? `In the Library as ${file.shortId}`
                    : "Sent"
                  : "Not finished"}
              </span>
            </li>
          ))}
        </ul>
      )}
    </Shell>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <main className="bg-background flex min-h-svh items-center justify-center px-4 py-10">
      <div className="flex w-full max-w-lg flex-col gap-6">{children}</div>
    </main>
  );
}
