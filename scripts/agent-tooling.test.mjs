// Every skill pinned in skills-lock.json is in the repo for agents to load, and the
// vendors' MCP servers are listed for sessions in this repo.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";

const root = new URL("../", import.meta.url);
const read = (path) => JSON.parse(readFileSync(new URL(path, root), "utf8"));

test("each pinned skill has its SKILL.md in .agents/skills and a link in .claude/skills", () => {
  const { skills } = read("skills-lock.json");
  for (const name of Object.keys(skills)) {
    assert.ok(existsSync(new URL(`.agents/skills/${name}/SKILL.md`, root)), `${name} in .agents`);
    assert.ok(existsSync(new URL(`.claude/skills/${name}/SKILL.md`, root)), `${name} in .claude`);
  }
});

test("the vendors' MCP servers are listed", () => {
  const servers = Object.keys(read(".mcp.json").mcpServers);
  for (const name of ["convex", "shadcn", "next-devtools", "mastra-docs", "better-auth"]) {
    assert.ok(servers.includes(name), name);
  }
});
