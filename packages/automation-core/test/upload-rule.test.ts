import { describe, expect, test } from "vitest";

import {
  AUTOMATION_FILE_FORMAT,
  AUTOMATION_FILE_VERSION,
  fitsUploadRule,
  hasUploadRule,
  nameWords,
  readAutomationFile,
} from "../src";

describe("upload trigger rules", () => {
  const call = { source: "zoom", fileName: "Coaching Call with Sam.mp4" };
  const lesson = { fileName: "Module 3 Lesson.mp4" };

  test("no rule takes every upload", () => {
    expect(fitsUploadRule({}, call)).toBe(true);
    expect(fitsUploadRule({ nameHas: [" "] }, lesson)).toBe(true);
    expect(hasUploadRule({})).toBe(false);
    expect(hasUploadRule({ nameHas: [" "] })).toBe(false);
  });

  test("From keeps a Zoom call apart from a file sent here", () => {
    expect(fitsUploadRule({ from: "zoom" }, call)).toBe(true);
    expect(fitsUploadRule({ from: "zoom" }, lesson)).toBe(false);
    expect(fitsUploadRule({ from: "here" }, lesson)).toBe(true);
    expect(fitsUploadRule({ from: "here" }, call)).toBe(false);
    // A link or a chat app is a file sent here too.
    expect(fitsUploadRule({ from: "here" }, { source: "link", fileName: "a.mp4" })).toBe(true);
    expect(fitsUploadRule({ from: "here" }, { source: "slack", fileName: "a.mp4" })).toBe(true);
  });

  test("Name has takes any one of its words, in any case", () => {
    expect(fitsUploadRule({ nameHas: ["lesson", "module"] }, lesson)).toBe(true);
    expect(fitsUploadRule({ nameHas: ["LESSON"] }, call)).toBe(false);
    expect(fitsUploadRule({ from: "zoom", nameHas: ["coaching"] }, call)).toBe(true);
    expect(fitsUploadRule({ from: "zoom", nameHas: ["lesson"] }, call)).toBe(false);
  });

  test("typed words are split on commas, with blanks left out", () => {
    expect(nameWords(" call,  coaching ,,")).toEqual(["call", "coaching"]);
    expect(nameWords("")).toEqual([]);
  });

  test("an automation file keeps the rules, and drops ones it cannot use", () => {
    const read = (rules: Record<string, unknown>) => {
      const result = readAutomationFile({
        format: AUTOMATION_FILE_FORMAT,
        version: AUTOMATION_FILE_VERSION,
        name: "Coaching clips",
        trigger: { kind: "upload", fileType: "video", ...rules },
        nodes: [{ id: "send", kind: "send", input: { url: "https://n8n.example/x" } }],
        edges: [],
      });
      return result.ok ? result.draft.trigger : null;
    };
    expect(read({ from: "zoom", nameHas: ["call", 3, " "] })).toEqual({
      kind: "upload",
      fileType: "video",
      from: "zoom",
      nameHas: ["call"],
    });
    expect(read({ from: "fax", nameHas: [] })).toEqual({ kind: "upload", fileType: "video" });
  });
});
