import { getNodeType, nodeTypeIndex } from "@takewon/automation-core";
import { describe, expect, test } from "vitest";
import {
  allowedInChatgpt,
  CHATGPT_STEPS,
  chatgptIndex,
  chatgptStepTools,
  isChatgptClient,
  stepOfTool,
  stepsNotForChatgpt,
} from "./mcpChatgpt";

describe("what ChatGPT may use", () => {
  test("every editing step it gets is a real step, with a tool name of its own", () => {
    for (const { type } of CHATGPT_STEPS) expect(getNodeType(type), type).toBeDefined();
    const tools = CHATGPT_STEPS.map((step) => step.tool);
    expect(new Set(tools).size).toBe(tools.length);
    for (const tool of tools) expect(tool).toMatch(/^[a-z_]+$/);
  });

  test("leaves out steps that send files away, run code or fetch from the web", () => {
    for (const type of [
      "send",
      "automation",
      "agent",
      "step:storage-upload-s3",
      "step:storage-upload-gcp",
      "step:code-execute-python",
      "step:ffmpeg-compose",
      "step:media-download",
      "step:image-screenshot-webpage",
    ]) {
      expect(allowedInChatgpt(type), type).toBe(false);
    }
    for (const type of [
      "trigger:upload",
      "if",
      "wait",
      "approval",
      "clips",
      "step:video-caption",
    ]) {
      expect(allowedInChatgpt(type), type).toBe(true);
    }
  });

  test("cuts the step list down to those, and names the others an automation has", () => {
    const index = chatgptIndex(nodeTypeIndex());
    expect(index).toContain("step:video-caption (");
    expect(index).toContain("trigger:upload (");
    expect(index).not.toContain("send (");
    expect(index).not.toContain("step:storage-upload-s3");
    const nodes = [
      { kind: "clips" },
      { kind: "send" },
      { kind: "step", stepId: "storage-upload-s3" },
      { kind: "send" },
    ];
    expect(stepsNotForChatgpt(nodes, (type) => getNodeType(type)!.title)).toEqual([
      "Send to a URL",
      "Upload to S3",
    ]);
  });

  test("knows ChatGPT by where it signs people in", () => {
    expect(isChatgptClient(["https://chatgpt.com/connector_platform_oauth_redirect"])).toBe(true);
    expect(isChatgptClient(["https://chatgpt.com/connector/oauth/PupUl0WE6p5s"])).toBe(true);
    expect(isChatgptClient(["https://platform.openai.com/apps-manage/oauth"])).toBe(true);
    expect(isChatgptClient(["https://claude.ai/api/mcp/auth_callback"])).toBe(false);
    expect(isChatgptClient(["https://notchatgpt.com/cb", "not a url"])).toBe(false);
    expect(isChatgptClient([])).toBe(false);
  });

  test("gives each step tool the step's own settings, without the file it is handed", () => {
    const tools = chatgptStepTools();
    expect(tools).toHaveLength(CHATGPT_STEPS.length);
    for (const tool of tools) {
      const type = stepOfTool(tool.name)!;
      const automatic = getNodeType(type)!.automatic;
      const schema = tool.inputSchema as {
        properties: Record<string, unknown>;
        required?: string[];
      };
      expect(schema.properties).toHaveProperty("upload_id");
      if (automatic) expect(schema.properties).not.toHaveProperty(automatic);
      expect(tool).toMatchObject({ readOnly: false, destructive: false, openWorld: true });
      expect(tool.description.length).toBeGreaterThan(80);
    }
    expect(stepOfTool("start_automation")).toBeUndefined();
  });
});
