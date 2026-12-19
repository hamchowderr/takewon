"use client";

import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import { useAction, useConvex, useMutation } from "convex/react";
import { useEffect, useRef } from "react";
import { toast } from "sonner";

import { clipName } from "@/components/automations/editor-export";
import { type ComputerDeps, type ComputerJob, runJob } from "@/lib/computer-link";
import {
  chooseFilesOnDesktop,
  chooseFolderOnDesktop,
  inDesktopApp,
  openOnDesktop,
  saveToDesktop,
  showOnDesktop,
  watchedFoldersOnDesktop,
  watchFolderOnDesktop,
} from "@/lib/desktop";
import { StoppedUpload, useSendFromDisk } from "@/lib/send-file";
import { useActiveTeam } from "@/lib/team-context";

/** How long to wait before asking again after the agent server could not be reached. */
const RETRY_AFTER_MS = 10_000;

/** Waits, or stops waiting when the loop ends. */
const pause = (ms: number, stop: AbortSignal) =>
  new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, ms);
    stop.addEventListener("abort", () => {
      clearTimeout(timer);
      resolve();
    });
  });

/**
 * In the desktop app: keeps the This Computer link open, so the agent can do the few
 * things it may do on this computer (lib/computer-link.ts), each after the person said
 * yes in the chat. The page keeps running while the window is closed to the tray, so the
 * link stays open too. Draws nothing, and does nothing at all in a browser.
 */
export function ComputerLink() {
  const team = useActiveTeam();
  const convex = useConvex();
  const startUpload = useAction(api.library.files.startUpload);
  const finishUpload = useMutation(api.library.storage.finishUpload);
  const fromDisk = useSendFromDisk();

  // The loop reads the newest of these, so a team switch or re-render never restarts it.
  const deps = useRef<ComputerDeps | null>(null);
  const latest: ComputerDeps = {
    teamId: team.id,
    watchedFolders: watchedFoldersOnDesktop,
    chooseFiles: chooseFilesOnDesktop,
    chooseFolder: chooseFolderOnDesktop,
    watchFolder: watchFolderOnDesktop,
    upload: async (file, prefix) => {
      const started = await startUpload({
        organizationId: team.id,
        prefix,
        fileName: file.name,
        contentType: file.contentType,
        size: file.size,
      });
      try {
        await fromDisk.send(started, file, () => {});
        await finishUpload({ uploadId: started.uploadId });
      } catch (caught) {
        // Stopped part way: it is listed on Uploads to carry on from there.
        if (!(caught instanceof StoppedUpload)) throw caught;
      }
    },
    folderTrigger: async (automationId) => {
      const automation = await convex.query(api.automations.automations.get, {
        automationId: automationId as Id<"automations">,
      });
      const trigger = automation?.trigger as { kind?: string; prefix?: string } | undefined;
      return automation && trigger?.kind === "folder"
        ? { name: automation.name, prefix: trigger.prefix ?? "" }
        : null;
    },
    editorFiles: (runId) =>
      convex.query(api.automations.runs.editorFiles, { runId: runId as Id<"runs"> }),
    saveToDesktop,
    clipName,
    open: openOnDesktop,
    show: showOnDesktop,
    tell: (message) => toast.info(message),
  };
  // Runs before the loop's effect below, so the first job already finds them.
  useEffect(() => {
    deps.current = latest;
  });

  useEffect(() => {
    if (!inDesktopApp()) return;
    const stop = new AbortController();

    async function answer(job: ComputerJob) {
      let body: { id: string; ok: boolean; result?: unknown; error?: string };
      try {
        body = { id: job.id, ok: true, result: await runJob(job, deps.current as ComputerDeps) };
      } catch (caught) {
        body = {
          id: job.id,
          ok: false,
          error: caught instanceof Error ? caught.message : String(caught),
        };
      }
      await fetch("/api/computer-link/result", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      }).catch(() => null);
    }

    async function loop() {
      while (!stop.signal.aborted) {
        try {
          const response = await fetch("/api/computer-link/next", { signal: stop.signal });
          if (!response.ok) throw new Error(String(response.status));
          const { job } = (await response.json()) as { job: ComputerJob | null };
          // Jobs run one at a time; a picker waits on the person before the next is taken.
          if (job) await answer(job);
        } catch {
          if (stop.signal.aborted) return;
          await pause(RETRY_AFTER_MS, stop.signal);
        }
      }
    }

    void loop();
    return () => stop.abort();
  }, []);

  return null;
}
