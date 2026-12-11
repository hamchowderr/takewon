import { describe, expect, test } from "vitest";
import { carriedOutByOf, isPickKind, type PickStep, pickQuestion } from "./pickAsk";

const words = [
  { text: "Hello", start: 0, end: 0.4 },
  { text: "there.", start: 0.5, end: 1 },
];
const step = (more: Partial<PickStep>): PickStep => ({
  kind: "moments",
  input: {},
  carriedOutBy: {},
  motion: null,
  title: "Episode 12",
  houseRules: "",
  model: null,
  brief: "",
  ...more,
});
const video = { duration: 0, avoid: [{ start: 3, end: 9 }] };

describe("what a pick asks the model", () => {
  test("keeps its keys in order, so a saved answer to the same question still matches", () => {
    const asked = pickQuestion(step({ model: "anthropic/claude-haiku-5-5" }), video, words);
    expect(Object.keys(asked)).toEqual([
      "kind",
      "title",
      "duration",
      "transcript",
      "settings",
      "avoid",
      "houseRules",
      "model",
    ]);
    expect(Object.keys(asked.settings)).toEqual([
      "count",
      "minSeconds",
      "maxSeconds",
      "platform",
      "topics",
      "lookFor",
    ]);
    // With no length known, the last word's end is the video's length.
    expect(asked.duration).toBe(1);
  });

  test("names the plan steps as the agent server knows them, and only moments avoid", () => {
    const broll = pickQuestion(
      step({ kind: "broll-plan", input: { lookFor: " hands " } }),
      video,
      words,
    );
    expect(broll.kind).toBe("broll");
    expect(broll).not.toHaveProperty("avoid");
    expect(broll.settings).toMatchObject({ lookFor: "hands" });
    expect(pickQuestion(step({ kind: "motion-plan" }), video, words).kind).toBe("motion");
    expect(pickQuestion(step({ kind: "chapters" }), video, words).kind).toBe("chapters");
  });

  test("knows which steps pick", () => {
    expect(isPickKind("carousel")).toBe(true);
    expect(isPickKind("step")).toBe(false);
  });

  test("a B-Roll plan is carried out by the Add B-Roll step after it", () => {
    const at = { x: 0, y: 0 };
    const plan = { id: "plan", kind: "broll-plan" as const, input: {}, position: at };
    const add = { id: "add", kind: "broll" as const, input: { often: "often" }, position: at };
    const edges = [{ id: "e", source: "plan", target: "add" }];
    expect(carriedOutByOf(plan, [plan, add], edges)).toEqual({ often: "often" });
    expect(carriedOutByOf(add, [plan, add], edges)).toEqual({});
  });
});
