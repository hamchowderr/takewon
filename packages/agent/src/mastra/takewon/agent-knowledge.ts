import { z } from "zod";

/**
 * # What the agent reads, for the Agent page's Knowledge tab
 *
 * The team's own Knowledge pages (`team:<team>`) and, under it, each client's
 * (`client:<team>:<client>`, with its pinned brief), read from the same Knowledge the
 * agent searches (lib/chat-knowledge.ts). The team is the one the person has open, from
 * the server's own session store, never from the request.
 */

export type AgentPage = {
  path: string;
  name: string;
  description: string | null;
  /** The person who added it (their user id), or the agent. */
  addedBy: string | null;
  updatedAt: number;
};

export type AgentKnowledge = {
  team: AgentPage[];
  clients: Array<{ clientId: string; pages: number; hasBrief: boolean }>;
};

/** What the Knowledge store gives this module: a narrow seam, so tests can stand in for it. */
export type KnowledgeReader = {
  pagesOf(scope: string): Promise<AgentPage[] | null>;
  childScopesOf(scope: string): Promise<string[]>;
};

type Page = {
  id: string;
  key?: string;
  name: string;
  description?: string;
  createdBy?: { author?: string };
  updatedAt: Date;
};

/** The reader over Takewon's real Knowledge. */
async function realReader(): Promise<KnowledgeReader> {
  const { chatKnowledge } = await import("../lib/chat-knowledge");
  const storage = await chatKnowledge.getStorage();
  return {
    async pagesOf(scope) {
      const [scopePage] = await storage.getScopesByAddress([scope]);
      if (!scopePage) return null;
      const read = await chatKnowledge.readScopeFor([scope]);
      const pages: AgentPage[] = [];
      let cursor: string | undefined;
      do {
        const out = await storage.listPages({ read, scopeId: scopePage.id, cursor, limit: 200 });
        for (const raw of out.pages as Page[]) {
          pages.push({
            path: raw.key ?? raw.id,
            name: raw.name,
            description: raw.description ?? null,
            addedBy: personAuthor(raw.createdBy?.author),
            updatedAt: new Date(raw.updatedAt).getTime(),
          });
        }
        cursor = out.nextCursor;
      } while (cursor && pages.length < 500);
      return pages;
    },
    async childScopesOf(scope) {
      const [scopePage] = await storage.getScopesByAddress([scope]);
      if (!scopePage) return [];
      const out = await storage.listChildScopes({ parentId: scopePage.id, limit: 200 });
      return (out.pages as Array<{ address?: string }>).flatMap((p) =>
        p.address ? [p.address] : [],
      );
    },
  };
}

let makeReader: () => Promise<KnowledgeReader> = realReader;

/** For tests: read pages from a stand-in. Pass nothing to undo. */
export function useKnowledgeReaderForTests(make?: () => Promise<KnowledgeReader>): void {
  makeReader = make ?? realReader;
}

/** A page's author as a person's id, or null for the agent, a sync or the boot import. */
function personAuthor(author: string | undefined): string | null {
  if (!author || author.includes(":")) return null;
  return author;
}

export async function agentKnowledge(teamId: string): Promise<AgentKnowledge> {
  const reader = await makeReader();
  const team = `team:${teamId}`;
  const pages = (await reader.pagesOf(team)) ?? [];
  const clientPrefix = `client:${teamId}:`;
  const clientScopes = (await reader.childScopesOf(team)).filter((s) => s.startsWith(clientPrefix));
  const clients = await Promise.all(
    clientScopes.map(async (scope) => {
      const own = (await reader.pagesOf(scope)) ?? [];
      return {
        clientId: scope.slice(clientPrefix.length),
        pages: own.filter((p) => p.path !== "brief").length,
        hasBrief: own.some((p) => p.path === "brief"),
      };
    }),
  );
  return {
    team: pages.sort((a, b) => b.updatedAt - a.updatedAt),
    clients,
  };
}

/** A new team page from the Agent page's Add Page. */
export const newPage = z.object({
  name: z.string().trim().min(1).max(120),
  body: z.string().trim().min(1).max(20000),
});

/** A page path from its name: "House Style!" becomes "house-style". */
export function pagePathOf(name: string): string {
  return (
    name
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[̀-ͯ]/g, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 80) || "page"
  );
}

type PageWriter = (input: {
  scope: string;
  path: string;
  author: string;
  name: string;
  description: string;
  body: string;
}) => Promise<{ status: string }>;

const writeToKnowledge: PageWriter = async (input) => {
  const { chatKnowledge } = await import("../lib/chat-knowledge");
  return chatKnowledge.upsertPage(input);
};
let writePage: PageWriter = writeToKnowledge;

/** For tests: catch page writes instead of storing them. Pass nothing to undo. */
export function usePageWriterForTests(write?: PageWriter): void {
  writePage = write ?? writeToKnowledge;
}

/** Adds (or replaces) one of the team's pages, as the person. */
export async function addTeamPage(
  teamId: string,
  person: string,
  page: z.infer<typeof newPage>,
): Promise<{ path: string; status: string }> {
  const path = pagePathOf(page.name);
  const firstLine = page.body.split("\n").find((line) => line.trim() && !line.startsWith("#"));
  const { status } = await writePage({
    scope: `team:${teamId}`,
    path,
    author: person,
    name: page.name,
    description: (firstLine ?? page.name).trim().slice(0, 300),
    body: page.body,
  });
  return { path, status };
}
