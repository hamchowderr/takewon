import { describe, expect, it } from "vitest";
import {
  type AgentTool,
  agentToolAsk,
  agentToolJob,
  agentToolSpec,
  agentToolsOf,
  agentToolsProblem,
  agentToolTypes,
  allNodeTypes,
  getNodeType,
  personOnly,
  toolNameFor,
  toolSendsOut,
  toolSettings,
} from "../src";

const trim: AgentTool = {
  type: "step:video-trim",
  name: "trim_video",
  whenToUse: "When a clip runs longer than the platform allows.",
  fixed: { video_crf: 20, start: "00:00:00" },
  decides: ["end"],
  maxUses: 2,
  askFirst: false,
};

const files = [
  { name: "keynote.mp4", url: "https://files.example/keynote.mp4" },
  { name: "q-and-a.mp4", url: "https://files.example/q-and-a.mp4" },
];

describe("Agent step tools", () => {
  it("offers only the toolkit's own steps, never logic, people or staged ready-mades", () => {
    const types = agentToolTypes(allNodeTypes()).map((one) => one.type);
    expect(types).toContain("step:video-trim");
    for (const canvasOnly of [
      "if",
      "wait",
      "approval",
      "edit-style",
      "automation",
      "clips",
      "agent",
    ]) {
      expect(types).not.toContain(canvasOnly);
    }
    expect(types.some((type) => type.startsWith("trigger:"))).toBe(false);
  });

  it("names a tool after its step", () => {
    expect(toolNameFor("Trim video")).toBe("trim_video");
    expect(toolNameFor("9:16 Reframe!")).toBe("reframe");
  });

  it("leaves the file and person-only settings out of what the agent can decide", () => {
    const trimType = getNodeType("step:video-trim")!;
    const names = toolSettings(trimType).map((one) => one.name);
    expect(names).toContain("end");
    expect(names).not.toContain("video_url");
    expect(personOnly(getNodeType("export")!, "platform")).toBe(true);
    expect(personOnly(trimType, "end")).toBe(false);
  });

  it("reads saved tools with defaults, and says what is wrong with them", () => {
    const [read] = agentToolsOf([{ type: "step:video-trim", name: "trim_video", maxUses: 99 }]);
    expect(read).toEqual({
      type: "step:video-trim",
      name: "trim_video",
      whenToUse: "",
      fixed: {},
      decides: [],
      maxUses: 10,
      askFirst: false,
    });
    expect(agentToolsOf([{ type: "step:video-trim", askFirst: true }])[0].askFirst).toBe(true);
    expect(agentToolsOf("nope")).toEqual([]);
    expect(agentToolsProblem([trim])).toBeNull();
    expect(agentToolsProblem([read])).toBe('Say when the agent should use "trim_video".');
    expect(agentToolsProblem([trim, trim])).toBe('Two tools are called "trim_video".');
    expect(agentToolsProblem([{ ...trim, name: "read_skill" }])).toBe(
      'Two tools are called "read_skill".',
    );
    expect(agentToolsProblem([{ ...trim, name: "Trim It" }])).toContain("lowercase letters");
    expect(agentToolsProblem([{ ...trim, type: "if" }])).toContain("no longer available");
    expect(agentToolsProblem([{ ...trim, decides: ["video_url"] }])).toContain(
      "a setting it does not have",
    );
  });

  it("tells the agent when to use it, what it runs, and only the settings it decides", () => {
    const spec = agentToolSpec(trim);
    expect(spec.name).toBe("trim_video");
    expect(spec.description).toMatch(
      /^When a clip runs longer than the platform allows\. It runs "Trim video": /,
    );
    expect(spec.description).toContain("Use it at most 2 times.");
    expect(spec.inputs.map((one) => [one.name, one.type])).toEqual([
      ["file", "text"],
      ["end", "text"],
    ]);
    expect(spec.description).not.toContain("approves");
    expect(agentToolSpec({ ...trim, askFirst: true }).description).toContain(
      "A person approves each use first and may change what you sent or say no.",
    );
  });

  it("asks for a list of files for a step that joins them", () => {
    const join = agentToolSpec({
      ...trim,
      type: "step:video-concatenate",
      name: "join",
      decides: [],
    });
    expect(join.inputs).toEqual([expect.objectContaining({ name: "files", type: "list" })]);
    const job = agentToolJob(
      { ...trim, type: "step:video-concatenate", fixed: {}, decides: [] },
      {
        files: ["keynote.mp4", "q-and-a.mp4"],
      },
      files,
    );
    expect(job).toEqual({
      stepId: "video-concatenate",
      input: { video_urls: [{ video_url: files[0].url }, { video_url: files[1].url }] },
    });
  });

  it("runs the person's fixed settings, the agent's decided ones and the named file", () => {
    const job = agentToolJob(
      trim,
      { file: "q-and-a.mp4", end: "00:00:30", start: "00:05:00", video_crf: 51 },
      files,
    );
    // The agent cannot change start or video_crf: the person fixed them.
    expect(job).toEqual({
      stepId: "video-trim",
      input: {
        video_crf: 20,
        start: "00:00:00",
        end: "00:00:30",
        video_url: "https://files.example/q-and-a.mp4",
      },
    });
  });

  it("tells the agent the right names when it names a file that did not reach the step", () => {
    expect(agentToolJob(trim, { file: "other.mp4" }, files)).toEqual({
      problem: "Name one file by its exact name. The files are: keynote.mp4, q-and-a.mp4.",
    });
  });
});

describe("agentToolAsk", () => {
  it("shows the file, the fixed settings and what the agent decided", () => {
    const ask = agentToolAsk(trim, { file: "keynote.mp4", end: "00:00:45", start: "00:09:00" });
    expect(ask.tool).toBe("trim_video");
    expect(ask.title).toBe(getNodeType("step:video-trim")!.title);
    expect(ask.files).toEqual(["keynote.mp4"]);
    const byName = Object.fromEntries(ask.settings.map((one) => [one.name, one]));
    // The agent can't move a fixed setting, so the person sees the fixed value.
    expect(byName.start).toMatchObject({ value: "00:00:00", mayChange: false });
    expect(byName.end).toMatchObject({ value: "00:00:45", mayChange: true, type: "text" });
    expect(byName.video_crf).toMatchObject({ value: 20, mayChange: false });
  });

  it("leaves out settings nobody set", () => {
    const ask = agentToolAsk({ ...trim, fixed: {} }, { file: "keynote.mp4" });
    expect(ask.settings.map((one) => one.name)).toEqual(["end"]);
    expect(ask.settings[0].value).toBeNull();
  });
});

describe("toolSendsOut", () => {
  it("is true only for steps that send files out to storage", () => {
    const sending = agentToolTypes(allNodeTypes())
      .filter((type) => toolSendsOut(type.type))
      .map((type) => type.type);
    expect(sending).toEqual(["step:storage-upload-gcp", "step:storage-upload-s3"]);
    expect(toolSendsOut("step:video-trim")).toBe(false);
    expect(toolSendsOut("agent")).toBe(false);
  });
});
