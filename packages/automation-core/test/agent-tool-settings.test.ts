import { describe, expect, test } from "vitest";
import { AGENT_TOOL_INFO, toolSettingProblem, toolSettingsOf } from "../src/agent-tool-settings";

describe("agent tool settings", () => {
  test("every tool's usual setting is one of its choices", () => {
    for (const tool of AGENT_TOOL_INFO) expect(tool.choices).toContain(tool.usual);
  });

  test("saved settings win; missing, retired or no-longer-allowed ones fall back", () => {
    const settings = toolSettingsOf({ build: "allow", switch: "allow", gone: "off" });
    expect(settings.build).toBe("allow");
    expect(settings.switch).toBe("ask");
    expect(settings.search).toBe("allow");
    expect(settings).not.toHaveProperty("gone");
    expect(Object.keys(settings)).toHaveLength(AGENT_TOOL_INFO.length);
  });

  test("problems name what is wrong", () => {
    expect(toolSettingProblem("build", "off")).toBeNull();
    expect(toolSettingProblem("switch", "allow")).toMatch(/not a setting/);
    expect(toolSettingProblem("missing", "ask")).toMatch(/no agent tool/);
    // The agent's own workings are not settings.
    for (const id of ["read", "helpers", "knowledge", "threads"]) {
      expect(toolSettingProblem(id, "off")).toMatch(/no agent tool/);
    }
  });
});
