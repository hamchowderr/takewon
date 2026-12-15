import { describe, expect, test } from "vitest";
import { AUTOMATION_FILE_FORMAT, AUTOMATION_FILE_VERSION, readAutomationFile } from "../src";

const file = (format: string) => ({
  format,
  version: AUTOMATION_FILE_VERSION,
  name: "Weekly clips",
  trigger: { kind: "manual" },
  nodes: [{ id: "send", kind: "send", input: { url: "https://n8n.example/x" } }],
  edges: [],
});

describe("automation file format", () => {
  test("new files say Takewon", () => {
    expect(AUTOMATION_FILE_FORMAT).toBe("takewon-automation");
    expect(readAutomationFile(file(AUTOMATION_FILE_FORMAT)).ok).toBe(true);
  });

  test("anything else is not an automation file", () => {
    expect(readAutomationFile(file("something-else")).ok).toBe(false);
  });

  test("an upload trigger keeps asking first, and only a real yes counts", () => {
    const read = (ask: unknown) => {
      const result = readAutomationFile({
        ...file(AUTOMATION_FILE_FORMAT),
        trigger: { kind: "upload", fileType: "video", maxSeconds: 90, ask },
      });
      return result.ok ? result.draft.trigger : null;
    };
    expect(read(true)).toEqual({ kind: "upload", fileType: "video", maxSeconds: 90, ask: true });
    expect(read("yes")).toEqual({ kind: "upload", fileType: "video", maxSeconds: 90 });
  });

  test("an Agent step keeps its tools", () => {
    const tool = {
      type: "step:video-trim",
      name: "trim_video",
      whenToUse: "Use it to cut the end off a video.",
      fixed: { start: "00:00:00" },
      decides: ["end"],
      maxUses: 2,
      askFirst: true,
    };
    const result = readAutomationFile({
      ...file(AUTOMATION_FILE_FORMAT),
      nodes: [{ id: "agent_1", kind: "agent", input: { prompt: "Trim it.", tools: [tool] } }],
    });
    expect(result.ok && result.draft.nodes[0].input.tools).toEqual([tool]);
  });

  describe("reading the file's steps", () => {
    const withNodes = (nodes: unknown[]) =>
      readAutomationFile({ ...file(AUTOMATION_FILE_FORMAT), nodes });
    const send = (id: string, more: Record<string, unknown> = {}) => ({
      id,
      kind: "send",
      input: { url: "https://n8n.example/x" },
      ...more,
    });

    test("a step id that is not a plain name is not a file", () => {
      expect(withNodes([send("1st")])).toMatchObject({ ok: false });
    });

    test("two steps with one id are refused", () => {
      expect(withNodes([send("a"), send("a")])).toEqual({
        ok: false,
        message: "Two steps in the file share the same id.",
      });
    });

    test("a kind of step or step this version lacks names it", () => {
      const kind = withNodes([{ id: "a", kind: "teleport", input: {} }]);
      expect(kind.ok === false && kind.message).toContain(": teleport.");
      const step = withNodes([{ id: "a", kind: "step", stepId: "video-teleport", input: {} }]);
      expect(step.ok === false && step.message).toContain(": video-teleport.");
    });

    test("places are kept inside the canvas and rounded", () => {
      const read = withNodes([send("a", { position: { x: 12.6, y: -900_000 } })]);
      expect(read.ok && read.draft.nodes[0].position).toEqual({ x: 13, y: -100_000 });
    });

    test("a step with no place lays every step out again", () => {
      const read = withNodes([send("a", { position: { x: 500, y: 500 } }), send("b")]);
      expect(read.ok).toBe(true);
      if (!read.ok) return;
      expect(read.draft.nodes.map((node) => node.position)).not.toContainEqual({
        x: 500,
        y: 500,
      });
    });

    test("settings this version does not use are left out, and said so", () => {
      const read = withNodes([
        send("a", { input: { url: "https://n8n.example/x", colour: "red" }, label: "  Hand on  " }),
      ]);
      expect(read.ok).toBe(true);
      if (!read.ok) return;
      expect(read.draft.nodes[0]).toMatchObject({
        label: "Hand on",
        input: { url: "https://n8n.example/x" },
      });
      expect(read.notes).toContain("Left out 1 setting this version does not use: colour.");
    });

    test("the automation a Run an automation step ran is picked again", () => {
      const read = withNodes([{ id: "a", kind: "automation", input: { automation: "abc" } }]);
      expect(read.ok).toBe(true);
      if (!read.ok) return;
      expect(read.draft.nodes[0].input.automation).toBeUndefined();
      expect(read.notes.join(" ")).toContain("A Run an automation step needs");
    });
  });
});
