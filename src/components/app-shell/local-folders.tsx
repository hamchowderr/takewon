"use client";

import { api } from "@convex/_generated/api";
import { useAction, useMutation } from "convex/react";
import type { FunctionArgs } from "convex/server";
import { ConvexError } from "convex/values";
import { useEffect, useRef } from "react";

import {
  inDesktopApp,
  landedFilesOnDesktop,
  landedSentOnDesktop,
  watchedFoldersOnDesktop,
} from "@/lib/desktop";
import { StoppedUpload, useSendFromDisk } from "@/lib/send-file";

/** How often watched folders are looked at. */
const LOOK_EVERY_MS = 15_000;
/** A file that fails this many times in a row is left until the app restarts. */
const TRIES = 3;

type FromComputer = NonNullable<
  FunctionArgs<typeof api.library.storage.startUpload>["fromComputer"]
>;

/** Whether the backend refused a file because the team already has one just like it. */
function alreadyIn(caught: unknown): boolean {
  return (
    caught instanceof ConvexError &&
    (caught.data as { code?: string } | undefined)?.code === "already_in"
  );
}

/** The storage folder a landed file goes to: the automation's folder, then where it was. */
export function storageFolder(prefix: string, inside: string): string {
  const base = prefix === "" || prefix.endsWith("/") ? prefix : `${prefix}/`;
  return inside ? `${base}${inside.replace(/^\/+|\/+$/g, "")}/` : base;
}

/**
 * In the desktop app: brings files added to a folder on this computer into the folder in
 * the team's storage that an automation watches, so its folder trigger starts runs as it
 * does for any file that lands there. Folders ticked under From This Computer in the
 * Library (Zoom, OBS, Google Drive...) are sent into Uploads instead. Runs on every page while the app is open; draws
 * nothing. In a browser it does nothing at all.
 */
export function LocalFolders() {
  const startUpload = useAction(api.library.files.startUpload);
  const startUploadsUpload = useAction(api.library.storage.startUpload);
  const finishUpload = useMutation(api.library.storage.finishUpload);
  const fromDisk = useSendFromDisk();
  const calls = useRef({ startUpload, startUploadsUpload, finishUpload, fromDisk });
  useEffect(() => {
    calls.current = { startUpload, startUploadsUpload, finishUpload, fromDisk };
  }, [startUpload, startUploadsUpload, finishUpload, fromDisk]);

  useEffect(() => {
    if (!inDesktopApp()) return;
    const failures = new Map<string, number>();
    let busy = false;
    let live = true;

    async function look() {
      if (busy) return;
      busy = true;
      try {
        for (const watch of await watchedFoldersOnDesktop()) {
          let landed;
          try {
            landed = await landedFilesOnDesktop(watch.automationId);
          } catch {
            continue;
          }
          for (const file of landed) {
            if (!live) return;
            if ((failures.get(file.path) ?? 0) >= TRIES) continue;
            const { startUpload, startUploadsUpload, finishUpload, fromDisk } = calls.current;
            try {
              let started;
              if (watch.source) {
                // From This Computer: into Uploads, in the folder named for the app.
                try {
                  started = await startUploadsUpload({
                    organizationId: watch.organizationId,
                    fileName: file.name,
                    contentType: file.contentType,
                    size: file.size,
                    fromComputer: watch.source as FromComputer,
                  });
                } catch (caught) {
                  // The team already has it (the same recording found somewhere else).
                  if (alreadyIn(caught)) {
                    await landedSentOnDesktop(watch.automationId, file.path);
                    continue;
                  }
                  throw caught;
                }
              } else {
                started = await startUpload({
                  organizationId: watch.organizationId,
                  prefix: storageFolder(watch.prefix, file.folder),
                  fileName: file.name,
                  contentType: file.contentType,
                  size: file.size,
                });
              }
              try {
                await fromDisk.send(started, file, () => {});
                await finishUpload({ uploadId: started.uploadId });
              } catch (caught) {
                // Stopped part way: it is listed on the Library to carry on from there.
                if (!(caught instanceof StoppedUpload)) throw caught;
              }
              await landedSentOnDesktop(watch.automationId, file.path);
              failures.delete(file.path);
            } catch {
              failures.set(file.path, (failures.get(file.path) ?? 0) + 1);
            }
          }
        }
      } finally {
        busy = false;
      }
    }

    void look();
    const timer = setInterval(() => void look(), LOOK_EVERY_MS);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, []);

  return null;
}
