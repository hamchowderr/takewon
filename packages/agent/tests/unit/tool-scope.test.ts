import { RequestContext } from "@mastra/core/request-context";
import { describe, expect, it } from "vitest";
import {
  APP_ONLY_TOOLS,
  ToolScopeProcessor,
  chatAppAskingSection,
} from "../../src/mastra/lib/tool-scope";

const TOOLS = ["ask_user", "submit_plan", "create_automation", "check_run"];
const scope = new ToolScopeProcessor({});

function context(values: Record<string, unknown>) {
  const requestContext = new RequestContext();
  for (const [key, value] of Object.entries(values)) requestContext.set(key, value);
  return requestContext;
}

function activeFor(values: Record<string, unknown>) {
  return scope.processInputStep({
    requestContext: context(values),
    tools: Object.fromEntries(TOOLS.map((name) => [name, {}])),
  } as never);
}

describe("tools in a chat app", () => {
  it("leaves out the tools that wait on an app screen, which a chat app never shows", () => {
    const result = activeFor({ channel: { platform: "teams" } });
    expect(result.activeTools).toEqual(["create_automation", "check_run"]);
    for (const name of APP_ONLY_TOOLS) expect(result.activeTools).not.toContain(name);
  });

  it("changes nothing in the app itself", () => {
    expect(activeFor({ controller: { session: {} } })).toEqual({});
    expect(activeFor({})).toEqual({});
  });

  it("tells the agent to ask in its message there, and only there", async () => {
    const now = new Date();
    expect(await chatAppAskingSection({ requestContext: context({ channel: {} }), now })).toMatch(
      /ask it plainly/,
    );
    expect(await chatAppAskingSection({ requestContext: context({}), now })).toBeUndefined();
  });
});
