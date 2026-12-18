import { afterEach, describe, expect, it } from "vitest";
import {
  type AgentPage,
  addTeamPage,
  agentKnowledge,
  pagePathOf,
  usePageWriterForTests,
  useKnowledgeReaderForTests,
} from "../../src/mastra/takewon/agent-knowledge";

/** The Agent page's Knowledge tab: the team's pages, and each client's, as the agent reads them. */

afterEach(() => {
  useKnowledgeReaderForTests();
  usePageWriterForTests();
});

const page = (path: string, at: number, addedBy: string | null = "u1"): AgentPage => ({
  path,
  name: path,
  description: null,
  addedBy,
  updatedAt: at,
});

describe("what the agent reads", () => {
  it("lists the team's pages newest first, and each client with its brief and pages", async () => {
    const pages: Record<string, AgentPage[]> = {
      "team:t1": [page("house-style", 1), page("hooks", 5)],
      "client:t1:c1": [page("brief", 2), page("likes", 3), page("dislikes", 4)],
      "client:t1:c2": [page("notes", 2)],
    };
    useKnowledgeReaderForTests(async () => ({
      pagesOf: async (scope) => pages[scope] ?? null,
      childScopesOf: async () => ["client:t1:c1", "client:t1:c2", "client:other:c9"],
    }));
    const found = await agentKnowledge("t1");
    expect(found.team.map((p) => p.path)).toEqual(["hooks", "house-style"]);
    expect(found.clients).toEqual([
      { clientId: "c1", pages: 2, hasBrief: true },
      { clientId: "c2", pages: 1, hasBrief: false },
    ]);
  });

  it("is empty for a team with no pages yet", async () => {
    useKnowledgeReaderForTests(async () => ({
      pagesOf: async () => null,
      childScopesOf: async () => [],
    }));
    expect(await agentKnowledge("t1")).toEqual({ team: [], clients: [] });
  });

  it("adds a page to the team's own pages, as the person", async () => {
    const written: unknown[] = [];
    usePageWriterForTests(async (input) => {
      written.push(input);
      return { status: "created" };
    });
    expect(
      await addTeamPage("t1", "u1", { name: "House Style!", body: "# Style\nShort and plain." }),
    ).toEqual({
      path: "house-style",
      status: "created",
    });
    expect(written).toEqual([
      {
        scope: "team:t1",
        path: "house-style",
        author: "u1",
        name: "House Style!",
        description: "Short and plain.",
        body: "# Style\nShort and plain.",
      },
    ]);
    expect(pagePathOf("!!!")).toBe("page");
  });
});
