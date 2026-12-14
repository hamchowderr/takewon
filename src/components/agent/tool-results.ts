import { count, folderText, isText, typeTitle } from "./tool-text";

/** What the skill check said, in a few words. */
const CHECK_WORDS: Record<string, string> = {
  passed: "check passed",
  warnings: "check found warnings an owner or admin has to accept",
  blocked: "blocked by the check, so it can't be published",
};

/** What came back from each tool, for the person, by the tool's name. */
const RESULTS: Record<string, (value: Record<string, unknown>) => string[]> = {
  dash_overview: (value) => {
    const rows = Array.isArray(value.automations) ? value.automations : [];
    if (rows.length === 0) return ["No automations yet."];
    // A count, not one line per automation: a team with twenty would fill the chat.
    const on = rows.filter((row: { on?: boolean }) => row.on).length;
    return [`${count(rows.length, "automation", "automations")}, ${on} on`];
  },
  would_do: (value) => {
    return isText(value.summary) ? [value.summary] : [];
  },
  save_team_skill: (value) => {
    if (isText(value.error)) return [value.error];
    const level = CHECK_WORDS[String(value.level)];
    return [`${value.made ? "Made" : "Changed"} in your draft${level ? ` · ${level}` : ""}`];
  },
  describe_automation: (value) => {
    const problems = Array.isArray(value.problems) ? value.problems : [];
    const lines = problems.map((problem) =>
      typeof problem === "string"
        ? problem
        : String((problem as { message?: unknown }).message ?? ""),
    );
    return lines.filter(Boolean).length > 0
      ? ["Still needed before it can run:", ...lines.filter(Boolean)]
      : ["Nothing is stopping it from running."];
  },
  change_automation: (value) => RESULTS.describe_automation(value),
  platform_guide: (value) => {
    const unknown = Array.isArray(value.unknown) ? value.unknown.filter(isText) : [];
    return unknown.length ? [`Not in the guide: ${unknown.join(", ")}`] : [];
  },
  motion_guide: () => {
    return [];
  },
  list_folder: (value) => {
    const folders = Array.isArray(value.folders) ? value.folders.length : 0;
    const files = Array.isArray(value.files) ? value.files.length : 0;
    if (folders + files === 0) return ["Nothing here yet."];
    return [
      [
        folders ? count(folders, "folder", "folders") : "",
        files ? count(files, "file", "files") : "",
      ]
        .filter(Boolean)
        .join(", "),
    ];
  },
  make_folder: (value) => {
    const made = Array.isArray(value.made) ? value.made.filter(isText) : [];
    return made.length ? [`Made ${made.map(folderText).join(", ")}`] : ["It was already there."];
  },
  computer_status: (value) => {
    return value.connected ? ["The desktop app is connected."] : ["The desktop app is not open."];
  },
  computer_choose_files: (value) => {
    const sent = Array.isArray(value.sent) ? value.sent.length : 0;
    const failed = Array.isArray(value.failed) ? value.failed.filter(isText) : [];
    return [
      sent ? `Sent ${count(sent, "file", "files")}` : "Nothing was chosen.",
      ...(failed.length ? [`Could not send: ${failed.join(", ")}`] : []),
    ];
  },
  computer_save_for_editor: (value) => {
    if (!isText(value.folder)) return [];
    return [
      `Saved to ${value.folder}`,
      ...(isText(value.opened) ? [`Opened ${value.opened}`] : []),
    ];
  },
  ask_for_help: (value) => {
    if (!(typeof value.number === "number")) return [];
    return [`Sent as request #${value.number}`];
  },
  move_files: (value) => {
    if (!(typeof value.moved === "number")) return [];
    return [`Moved ${count(value.moved, "file", "files")}`];
  },
  list_uploads: (value) => {
    const rows = Array.isArray(value.uploads) ? value.uploads : [];
    return rows.length === 0 ? ["No uploads yet."] : [count(rows.length, "file", "files")];
  },
  try_automation: (value) => {
    if (!(typeof value.fileName === "string")) return [];
    return [`Started on ${value.fileName}`];
  },
  make_carousel: (value) => {
    if (value.status === "done") {
      const files = Array.isArray(value.files) ? value.files.filter(isText) : [];
      return files.length ? [`Drawn as ${files.join(", ")}`] : ["It is drawn."];
    }
    if (value.status === "failed") {
      return [`It failed${isText(value.error) ? `: ${String(value.error).slice(0, 200)}` : "."}`];
    }
    return ["Drawing."];
  },
  check_carousel: (value) => RESULTS.make_carousel(value),
  search_styles: (value) => {
    if (!(typeof value.total === "number")) return [];
    const entries = Array.isArray(value.entries) ? value.entries : [];
    const names = entries
      .map((entry) => (entry as { name?: unknown }).name)
      .filter(isText)
      .slice(0, 5);
    return value.total === 0
      ? ["Nothing matched."]
      : [
          `Found ${count(value.total as number, "match", "matches")}${names.length ? `: ${names.join(", ")}` : ""}`,
        ];
  },
  draft_style: (value) => {
    if (!isText(value.name)) return [];
    return [`Saved "${value.name}" as a draft`];
  },
  draft_edit_style: (value) => RESULTS.draft_style(value),
  preview_style: (value) => {
    if (value.status === "ready") return [`Ready${isText(value.on) ? `, on ${value.on}` : ""}`];
    if (value.status === "failed") {
      return [`It failed${isText(value.error) ? `: ${String(value.error).slice(0, 200)}` : "."}`];
    }
    if (value.status === "none") return ["Not previewed yet."];
    return ["Drawing it on your video."];
  },
  check_style_preview: (value) => RESULTS.preview_style(value),
  check_job: (value) => {
    if (value.status === "done") {
      const made = Array.isArray(value.made) ? value.made.filter(isText) : [];
      return made.length ? [`Made ${made.join(", ")}`] : ["It finished."];
    }
    if (value.status === "failed") {
      return [`It failed${isText(value.error) ? `: ${String(value.error).slice(0, 200)}` : "."}`];
    }
    return ["Still going."];
  },
  save_team_step: (value) => {
    if (!isText(value.title)) return [];
    return [`"${value.title}" is now in your step list`];
  },
  check_run: (value) => {
    const steps = (Array.isArray(value.steps) ? value.steps : []) as {
      type?: string;
      name?: string | null;
      status?: string;
      madeCount?: number;
      error?: string | null;
    }[];
    const lines = steps.map((step) => {
      const label = step.name ?? (step.type ? typeTitle(step.type) : "A step");
      if (step.status === "failed") return `${label}: failed${step.error ? `: ${step.error}` : ""}`;
      if (step.status === "done")
        return `${label}: made ${count(step.madeCount ?? 0, "file", "files")}`;
      if (step.status === "waiting_approval") return `${label}: waiting for someone to approve`;
      return `${label}: ${step.status === "running" ? "running" : "not started yet"}`;
    });
    const head =
      value.status === "done"
        ? "The run finished."
        : value.status === "failed"
          ? "The run failed."
          : value.status === "waiting"
            ? "The run is waiting."
            : value.status === "cancelled"
              ? "The run was cancelled."
              : "The run is still going.";
    return [head, ...lines];
  },
};

/** What came back, for the person: short facts only, never the raw result. */
export function resultWords(name: string | undefined, result: unknown): string[] {
  const value = (result && typeof result === "object" ? result : {}) as Record<string, unknown>;
  return name && Object.hasOwn(RESULTS, name) ? RESULTS[name](value) : [];
}
