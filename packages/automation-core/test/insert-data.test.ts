import { describe, expect, it } from "vitest";
import {
  fillTemplates,
  flattenForInsert,
  insertGroups,
  type LastRunData,
  promptPreview,
  readLabel,
  shortValue,
} from "../src";

const before = [
  {
    id: "agent_1",
    kind: "agent" as const,
    input: { prompt: "Pick one.", answer: "pick-files" },
    title: "Pick the teaser",
  },
  { id: "trim", kind: "step" as const, stepId: "video-trim", input: {}, title: "Trim" },
];

describe("insert data", () => {
  it("opens up results and writes values short", () => {
    expect(flattenForInsert({ titles: ["a", "b"], best: { title: "Hi" } }, "result")).toEqual({
      "result.titles": "2 items",
      "result.best.title": "Hi",
    });
    expect(shortValue("x".repeat(200))).toHaveLength(160);
    expect(readLabel("result.best_title")).toBe("Best Title");
    expect(readLabel("client.name")).toBe("Who It Is For");
  });

  it("lists what a prompt can read, without a past run", () => {
    const groups = insertGroups({ before, startGivesFile: true, last: null });
    expect(groups.map((group) => group.title)).toEqual([
      "The File That Started the Run",
      "Pick the teaser",
      "Trim",
      "This Run",
    ]);
    expect(groups[1].rows.map((row) => row.read)).toEqual([
      "steps.agent_1.urls",
      "steps.agent_1.answer.picked",
      "steps.agent_1.answer.why",
    ]);
    expect(groups[3].rows.map((row) => row.read)).toEqual([
      "client.name",
      "run.automation",
      "run.started_at",
      "project.name",
    ]);
    expect(groups.flatMap((group) => group.rows).every((row) => row.value === null)).toBe(true);
  });

  it("shows the last run's values, and each row fills in at run time", () => {
    const last: LastRunData = {
      trigger: { file_url: "https://x/talk.mp4", transcript: "[0:00] Hello", "body.title": "Ep 4" },
      run: { "client.name": "Northwind Talks", "project.name": "December", "project.slot": "Reel" },
      steps: { trim: { urls: "1 item", "result.duration": "31" } },
    };
    const groups = insertGroups({ before, startGivesFile: false, last });
    const rows = groups.flatMap((group) => group.rows);
    expect(rows.find((row) => row.read === "trigger.body.title")).toEqual({
      label: "Title",
      read: "trigger.body.title",
      value: "Ep 4",
    });
    expect(rows.find((row) => row.read === "steps.trim.result.duration")?.value).toBe("31");
    expect(rows.find((row) => row.read === "project.slot")?.value).toBe("Reel");

    const context = {
      inputs: [],
      trigger: { file_url: "https://x/talk.mp4", transcript: "Hello", body: { title: "Ep 4" } },
      steps: { trim: { urls: ["https://x/t.mp4"], result: { duration: 31 } } },
      run: { automation: "Weekly", started_at: "2026-12-02T19:40:00.000Z" },
      client: { name: "Northwind Talks" },
      project: { name: "December", slot: "Reel" },
    };
    for (const row of rows.filter((one) => !one.read.startsWith("steps.agent_1"))) {
      expect(() => fillTemplates(`{{${row.read}}}`, context)).not.toThrow();
    }
  });

  it("offers an Agent step's answer for each file, with the last run's first file", () => {
    const last: LastRunData = {
      trigger: {},
      run: {},
      steps: { agent_1: { "result.files": "2 items", "answer.picked": "part 1.mp4" } },
    };
    const rows = insertGroups({ before, startGivesFile: false, last })[0].rows;
    expect(rows.map((row) => [row.label, row.read, row.value])).toEqual([
      ["Every File", "steps.agent_1.urls", null],
      ["Picked", "steps.agent_1.answer.picked", "part 1.mp4"],
      ["Why", "steps.agent_1.answer.why", null],
    ]);
    expect(promptPreview("Use {{steps.agent_1.answer.picked}}", last)).toBe("Use part 1.mp4");
  });

  it("reads a prompt back in plain words", () => {
    const prompt = "For {{client.name}}: {{ steps.agent_1.result.why }} ({{trigger.body.title}})";
    expect(promptPreview(prompt, null)).toBe("For [Who It Is For]: [Why] ([Title])");
    const last: LastRunData = {
      trigger: { "body.title": "Ep 4" },
      run: { "client.name": "Northwind Talks" },
      steps: { agent_1: { "result.why": "It opens on the joke." } },
    };
    expect(promptPreview(prompt, last)).toBe("For Northwind Talks: It opens on the joke. (Ep 4)");
  });
});
