import { allSteps } from "@takewon/step-catalog";
import { describe, expect, it } from "vitest";

import { allNodeTypes, getNodeType } from "../src/registry";
import type { JsonSchema } from "../src/registry-types";

/** Every setting in a schema, nested ones included, with its path. */
function settingsOf(schema: JsonSchema, path = ""): [string, Record<string, unknown>][] {
  const found: [string, Record<string, unknown>][] = [];
  for (const [name, raw] of Object.entries(schema.properties ?? {})) {
    const setting = raw as Record<string, unknown>;
    found.push([`${path}${name}`, setting]);
    if (setting.properties) found.push(...settingsOf(setting as JsonSchema, `${path}${name}.`));
    const items = setting.items as JsonSchema | undefined;
    if (items?.properties) found.push(...settingsOf(items, `${path}${name}[].`));
  }
  return found;
}

// The agent reads these descriptions to fill settings and to use steps as tools, so a
// setting without one is a setting it has to guess.
describe("every step explains itself", () => {
  it("describes every setting, nested ones too", () => {
    const missing = allNodeTypes().flatMap((nodeType) =>
      settingsOf(nodeType.settings)
        .filter(([, setting]) => !setting.description)
        .map(([path]) => `${nodeType.type} ${path}`),
    );
    expect(missing).toEqual([]);
  });

  it("says what every step hands on", () => {
    for (const nodeType of allNodeTypes().filter((one) => one.role === "action")) {
      if (nodeType.gives === "nothing") continue;
      expect(nodeType.results?.length, nodeType.type).toBeGreaterThan(0);
      for (const result of nodeType.results ?? []) {
        expect(result.description, `${nodeType.type} ${result.read}`).toMatch(/\w/);
      }
    }
  });

  it("lists what a step whose result is data holds", () => {
    const dataSteps = allSteps.filter((step) => step.output === "json");
    expect(dataSteps.length).toBeGreaterThan(0);
    for (const step of dataSteps) {
      expect(Object.keys(step.results ?? {}).length, step.id).toBeGreaterThan(0);
    }
  });

  it("names results the way placeholders read them", () => {
    expect(getNodeType("step:audio-beats")?.results).toContainEqual({
      read: "result.tempo",
      description:
        "Beats per minute, or null when no beat was found. Only there when the step ran as one job.",
    });
    expect(getNodeType("step:media-silence-detect")?.results?.map((one) => one.read)).toEqual([
      "result",
    ]);
    expect(getNodeType("moments")?.results?.map((one) => one.read)).toEqual(["url", "urls"]);
    expect(getNodeType("trigger:upload")?.results).toBeUndefined();
  });
});
