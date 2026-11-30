/**
 * The page's half of the This Computer link (packages/agent takewon/computer-link.ts).
 *
 * In the desktop app, the page asks the agent server for jobs on this computer and does
 * them with the app's own commands. It only knows the jobs below, and each goes through a
 * command the app already limits: files the person picks, a folder they choose, and files
 * the app saved in its own exports folder. Anything else is refused.
 *
 * Kept free of React so the jobs can be tested on their own; components/app-shell/
 * computer-link.tsx runs the loop and hands in the real dependencies.
 */
import { EDITORS } from "@takewon/timeline-export";

import type { DesktopSaved, DesktopWatch, DiskFile } from "@/lib/desktop";

export type ComputerJob = { id: string; kind: string; args: Record<string, unknown> };

/** A run's files for editors, as `runs.editorFiles` gives them. */
export type EditorFiles = {
  folder: string;
  files: { name: string; text: string; editors: string[]; captions?: boolean }[];
  recordings: { name: string; url: string }[];
  clips: string[];
  clipNames: Record<string, string>;
};

/** Everything a job may use. The component passes the app's commands and Convex calls. */
export type ComputerDeps = {
  teamId: string;
  watchedFolders: () => Promise<DesktopWatch[]>;
  chooseFiles: () => Promise<DiskFile[] | null>;
  chooseFolder: () => Promise<string | null>;
  watchFolder: (watch: DesktopWatch) => Promise<DesktopWatch>;
  /** Sends one picked file into the team's storage under `prefix`. */
  upload: (file: DiskFile, prefix: string) => Promise<void>;
  /** The automation, when it starts from a folder: its name and that folder in storage. */
  folderTrigger: (automationId: string) => Promise<{ name: string; prefix: string } | null>;
  editorFiles: (runId: string) => Promise<EditorFiles | null>;
  saveToDesktop: (
    folder: string,
    files: { name: string; text: string }[],
    downloads: { name: string; url: string }[],
  ) => Promise<DesktopSaved | null>;
  clipName: (url: string, index: number, names: Record<string, string>) => string;
  open: (path: string) => Promise<boolean>;
  show: (path: string) => Promise<boolean>;
  /** Shows the person what the agent is doing on their computer. */
  tell: (message: string) => void;
};

/** Where picked files go in the team's storage. */
export const PICKED_FOLDER = "Uploads/";

/** A folder inside Uploads named by the agent, made safe: no climbing out, no odd marks. */
export function uploadsFolder(folder: unknown): string {
  if (typeof folder !== "string") return PICKED_FOLDER;
  const parts = folder
    .split(/[\\/]+/)
    .map((part) => part.replace(/[<>:"|?*\u0000-\u001f]/g, "").trim())
    .filter((part) => part && part !== "." && part !== "..");
  const inside = parts.join("/").replace(/^Uploads(\/|$)/i, "");
  return inside ? `${PICKED_FOLDER}${inside}/` : PICKED_FOLDER;
}

const text = (value: unknown, name: string): string => {
  if (typeof value !== "string" || !value) throw new Error(`The job has no ${name}.`);
  return value;
};

/** Does one job and says what came of it. Throws with a plain reason when it cannot. */
export async function runJob(job: ComputerJob, deps: ComputerDeps): Promise<unknown> {
  switch (job.kind) {
    case "status": {
      const watches = await deps.watchedFolders();
      return {
        watchedFolders: watches
          .filter((watch) => watch.organizationId === deps.teamId)
          .map((watch) => ({ automationName: watch.automationName, folder: watch.folder })),
      };
    }

    case "choose_files": {
      const prefix = uploadsFolder(job.args.folder);
      deps.tell("The agent opened your file picker. Choose what to send to Takewon.");
      const files = (await deps.chooseFiles()) ?? [];
      const sent: { name: string; folder: string }[] = [];
      const failed: string[] = [];
      for (const file of files) {
        try {
          await deps.upload(file, prefix);
          sent.push({ name: file.name, folder: prefix });
        } catch {
          failed.push(file.name);
        }
      }
      return { sent, failed };
    }

    case "watch_folder": {
      const automationId = text(job.args.automationId, "automation");
      const trigger = await deps.folderTrigger(automationId);
      if (!trigger) {
        throw new Error("That automation does not start from a folder, so no folder can feed it.");
      }
      deps.tell(`The agent opened your folder picker for "${trigger.name}".`);
      const folder = await deps.chooseFolder();
      if (!folder) return { watching: false, folder: null };
      const watch = await deps.watchFolder({
        automationId,
        automationName: trigger.name,
        organizationId: deps.teamId,
        prefix: trigger.prefix,
        folder,
      });
      return { watching: true, folder: watch.folder };
    }

    case "save_for_editor": {
      const runId = text(job.args.runId, "run");
      const result = await deps.editorFiles(runId);
      if (!result) throw new Error("This run has no cuts to open in an editor.");
      deps.tell("The agent is saving a run's files to this computer.");
      const downloads = [
        ...result.recordings,
        ...result.clips.map((url, index) => ({
          url,
          name: deps.clipName(url, index, result.clipNames),
        })),
      ];
      const saved = await deps.saveToDesktop(
        result.folder,
        result.files.map(({ name, text }) => ({ name, text })),
        downloads,
      );
      if (!saved)
        throw new Error("The desktop app could not save the files. It may be an older version.");
      let opened: string | null = null;
      const editor = EDITORS.find((each) => each.id === job.args.open);
      if (editor) {
        const timeline = result.files.find((file) => file.editors.includes(editor.name));
        const path = saved.files.find((file) => file.name === timeline?.name)?.path;
        if (!path)
          throw new Error(`The run has no timeline for ${editor.name}. The files are saved.`);
        if (await deps.open(path)) opened = timeline?.name ?? null;
      }
      return { folder: saved.folder, files: saved.files, failed: saved.failed, opened };
    }

    case "open_saved": {
      const path = text(job.args.path, "file");
      const done = job.args.show === true ? await deps.show(path) : await deps.open(path);
      // The app opens only files it saved itself, in its own exports folder.
      if (!done) throw new Error("That file could not be opened. Only files Takewon saved can be.");
      return { done };
    }

    default:
      throw new Error(`The desktop app does not know how to "${job.kind}".`);
  }
}
