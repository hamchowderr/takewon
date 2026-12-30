import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { describe, expect, test } from "vitest";
import { setUp } from "./mcp.testkit";

describe("the MCP server, from the official MCP client", () => {
  test("connects, lists the tools, calls one and reads the run page", async () => {
    const { t, key } = await setUp();
    const transport = new StreamableHTTPClientTransport(new URL("https://takewon.test/mcp"), {
      requestInit: { headers: { authorization: `Bearer ${key}` } },
      fetch: (url, init) => t.fetch(new URL(String(url)).pathname, init),
    });
    const client = new Client({ name: "official-client-test", version: "1.0.0" });
    await client.connect(transport);
    try {
      expect(client.getServerVersion()).toMatchObject({ name: "takewon" });

      const { tools } = await client.listTools();
      const check = tools.find((tool) => tool.name === "check_run");
      expect(check?.annotations?.readOnlyHint).toBe(true);
      expect(check?._meta).toMatchObject({ ui: { resourceUri: "ui://takewon/run.html" } });

      const listed = await client.callTool({ name: "list_automations", arguments: {} });
      expect(listed.isError).toBe(false);
      const [first] = listed.content as { type: string; text: string }[];
      expect(JSON.parse(first.text)).toEqual([expect.objectContaining({ name: "Weekly clips" })]);

      const page = await client.readResource({ uri: "ui://takewon/run.html" });
      expect(page.contents[0]).toMatchObject({
        uri: "ui://takewon/run.html",
        mimeType: "text/html;profile=mcp-app",
      });
    } finally {
      await client.close();
    }
  });
});
