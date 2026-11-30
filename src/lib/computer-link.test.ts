import { describe, expect, test, vi } from "vitest";

import { type ComputerDeps, type EditorFiles, runJob, uploadsFolder } from "./computer-link";

const WATCH = {
  automationId: "auto1",
  automationName: "Weekly clips",
  organizationId: "team_1",
  prefix: "incoming/",
  folder: "C:\\Users\\Sam\\Videos\\Recordings",
};

const FILES: EditorFiles = {
  folder: "Weekly clips 2026-11-29",
  files: [
    { name: "Weekly clips.xml", text: "<xmeml/>", editors: ["Premiere Pro", "DaVinci Resolve"] },
    { name: "Weekly clips.fcpxml", text: "<fcpxml/>", editors: ["Final Cut Pro"] },
    { name: "Weekly clips.srt", text: "1", editors: [], captions: true },
  ],
  recordings: [{ name: "Interview.mp4", url: "https://bucket/Interview.mp4" }],
  clips: ["https://bucket/clip-a.mp4"],
  clipNames: {},
};

const SAVED_AT = "C:\\Users\\Sam\\Videos\\Takewon\\Weekly clips 2026-11-29";

function deps(over: Partial<ComputerDeps> = {}): ComputerDeps {
  return {
    teamId: "team_1",
    watchedFolders: vi.fn(async () => [WATCH, { ...WATCH, organizationId: "other_team" }]),
    chooseFiles: vi.fn(async () => []),
    chooseFolder: vi.fn(async () => null),
    watchFolder: vi.fn(async (watch) => watch),
    upload: vi.fn(async () => undefined),
    folderTrigger: vi.fn(async () => ({ name: "Weekly clips", prefix: "incoming/" })),
    editorFiles: vi.fn(async () => FILES),
    saveToDesktop: vi.fn(async (_folder, files, downloads) => ({
      folder: SAVED_AT,
      files: [...files, ...downloads].map((file) => ({
        name: file.name,
        path: `${SAVED_AT}\\${file.name}`,
      })),
      failed: [],
    })),
    clipName: (_url, index) => `${String(index + 1).padStart(2, "0")} clip.mp4`,
    open: vi.fn(async () => true),
    show: vi.fn(async () => true),
    tell: vi.fn(),
    ...over,
  };
}

const job = (kind: string, args: Record<string, unknown> = {}) => ({ id: "job-1", kind, args });

describe("a job from the agent on this computer", () => {
  test("status lists only this team's watched folders", async () => {
    await expect(runJob(job("status"), deps())).resolves.toEqual({
      watchedFolders: [{ automationName: "Weekly clips", folder: WATCH.folder }],
    });
  });

  test("picked files go to Uploads, or a folder inside it, and the person is told the picker is open", async () => {
    const picked = [
      { path: "C:\\a.mp4", name: "a.mp4", size: 10, contentType: "video/mp4" },
      { path: "C:\\b.mp4", name: "b.mp4", size: 10, contentType: "video/mp4" },
    ];
    const upload = vi.fn(async (file: { name: string }) => {
      if (file.name === "b.mp4") throw new Error("bucket refused");
    });
    const d = deps({ chooseFiles: vi.fn(async () => picked), upload });
    await expect(runJob(job("choose_files", { folder: "Interviews" }), d)).resolves.toEqual({
      sent: [{ name: "a.mp4", folder: "Uploads/Interviews/" }],
      failed: ["b.mp4"],
    });
    expect(upload).toHaveBeenCalledWith(picked[0], "Uploads/Interviews/");
    expect(d.tell).toHaveBeenCalledWith(expect.stringMatching(/file picker/));
  });

  test("choosing nothing sends nothing", async () => {
    const d = deps({ chooseFiles: vi.fn(async () => null) });
    await expect(runJob(job("choose_files"), d)).resolves.toEqual({ sent: [], failed: [] });
    expect(d.upload).not.toHaveBeenCalled();
  });

  test("a folder named by the agent can never climb out of Uploads", () => {
    expect(uploadsFolder(undefined)).toBe("Uploads/");
    expect(uploadsFolder("../../secrets")).toBe("Uploads/secrets/");
    expect(uploadsFolder("Uploads/Interviews/May")).toBe("Uploads/Interviews/May/");
    expect(uploadsFolder("a:b*c")).toBe("Uploads/abc/");
  });

  test("a chosen folder feeds an automation that starts from a folder", async () => {
    const d = deps({ chooseFolder: vi.fn(async () => WATCH.folder) });
    await expect(runJob(job("watch_folder", { automationId: "auto1" }), d)).resolves.toEqual({
      watching: true,
      folder: WATCH.folder,
    });
    expect(d.watchFolder).toHaveBeenCalledWith(WATCH);
  });

  test("an automation that does not start from a folder is refused before any picker opens", async () => {
    const d = deps({ folderTrigger: vi.fn(async () => null) });
    await expect(runJob(job("watch_folder", { automationId: "auto2" }), d)).rejects.toThrow(
      /does not start from a folder/,
    );
    expect(d.chooseFolder).not.toHaveBeenCalled();
  });

  test("a run's files are saved in one folder and the timeline opens in the editor asked for", async () => {
    const d = deps();
    const result = await runJob(job("save_for_editor", { runId: "run1", open: "finalcut" }), d);
    expect(d.saveToDesktop).toHaveBeenCalledWith(
      "Weekly clips 2026-11-29",
      FILES.files.map(({ name, text }) => ({ name, text })),
      [
        { name: "Interview.mp4", url: "https://bucket/Interview.mp4" },
        { name: "01 clip.mp4", url: "https://bucket/clip-a.mp4" },
      ],
    );
    expect(d.open).toHaveBeenCalledWith(`${SAVED_AT}\\Weekly clips.fcpxml`);
    expect(result).toMatchObject({ folder: SAVED_AT, failed: [], opened: "Weekly clips.fcpxml" });
  });

  test("saving without an editor opens nothing", async () => {
    const d = deps();
    await expect(runJob(job("save_for_editor", { runId: "run1" }), d)).resolves.toMatchObject({
      opened: null,
    });
    expect(d.open).not.toHaveBeenCalled();
  });

  test("a run with no cuts says so", async () => {
    const d = deps({ editorFiles: vi.fn(async () => null) });
    await expect(runJob(job("save_for_editor", { runId: "run1" }), d)).rejects.toThrow(/no cuts/);
  });

  test("a saved file opens, or shows in its folder", async () => {
    const d = deps();
    await runJob(job("open_saved", { path: "C:\\x.xml" }), d);
    await runJob(job("open_saved", { path: "C:\\x.xml", show: true }), d);
    expect(d.open).toHaveBeenCalledWith("C:\\x.xml");
    expect(d.show).toHaveBeenCalledWith("C:\\x.xml");
  });

  test("a file the app did not save is refused", async () => {
    const d = deps({ open: vi.fn(async () => false) });
    await expect(runJob(job("open_saved", { path: "C:\\Windows\\x.exe" }), d)).rejects.toThrow(
      /Only files Takewon saved/,
    );
  });

  test("anything else is refused", async () => {
    await expect(runJob(job("run_command", { command: "rm -rf /" }), deps())).rejects.toThrow(
      /does not know how/,
    );
  });
});
