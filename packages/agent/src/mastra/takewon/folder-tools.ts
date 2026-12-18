import { createTool } from "@mastra/core/tools";
import { z } from "zod";
import { dashFor, dash, plainError } from "./convex";
import { userOf } from "./tool-context";

/** Keyed by tool id: the key is the name the model, approvals and categories use. */

/**
 * A folder as the person or the model writes it ("Podcasts/Raw", "/podcasts/raw/") in
 * the form the bucket uses: no slash in front, one after, "" for the top of the team's files (its own folder in the bucket).
 */
export function folderKey(path: string | undefined): string {
  const parts = (path ?? "")
    .split("/")
    .map((part) => part.trim())
    .filter(Boolean);
  return parts.length ? `${parts.join("/")}/` : "";
}

const folderPath = z
  .string()
  .describe('A folder, written like "Podcasts/Raw". Leave empty for the top of the team’s files.');

export const listFolder = createTool({
  id: "list_folder",
  description:
    "What is in one folder of the team's storage: its folders and its files (key, name, kind, size). Use it to find a file, to see whether a folder exists, and before moving anything.",
  inputSchema: z.object({ folder: folderPath.optional() }),
  outputSchema: z.object({
    folder: z.string(),
    folders: z.array(z.string()),
    files: z.array(
      z.object({ key: z.string(), name: z.string(), kind: z.string(), size: z.number() }),
    ),
    more: z.boolean(),
  }),
  execute: async ({ folder }, ctx) => {
    const { client, session } = dashFor(userOf(ctx));
    if (!session.organizationId) throw new Error("No team is open on the dashboard.");
    const prefix = folderKey(folder);
    try {
      const page = (await client.action(dash.library.files.list, {
        organizationId: session.organizationId,
        prefix,
      })) as {
        folders: { key: string; name: string }[];
        files: { key: string; name: string; kind: string; size: number }[];
        next: string | null;
      };
      return {
        folder: prefix,
        folders: page.folders.map((found) => found.key),
        files: page.files.map(({ key, name, kind, size }) => ({ key, name, kind, size })),
        more: page.next !== null,
      };
    } catch (caught) {
      throw new Error(plainError(caught));
    }
  },
});

export const makeFolder = createTool({
  id: "make_folder",
  description:
    'Make a folder in the team\'s storage, with any folders above it that are missing ("Podcasts/Raw" makes Podcasts, then Raw inside it). Folders that already exist are left as they are. Make the folder before building an automation that starts from it.',
  inputSchema: z.object({ path: folderPath.min(1) }),
  outputSchema: z.object({ folder: z.string(), made: z.array(z.string()) }),
  execute: async ({ path }, ctx) => {
    const { client, session } = dashFor(userOf(ctx));
    if (!session.organizationId) throw new Error("No team is open on the dashboard.");
    const organizationId = session.organizationId;
    const target = folderKey(path);
    if (!target) throw new Error("Say which folder to make.");
    const made: string[] = [];
    let parent = "";
    try {
      for (const name of target.slice(0, -1).split("/")) {
        const here = `${parent}${name}/`;
        const existing = (await client.action(dash.library.files.folders, {
          organizationId,
          prefix: parent,
        })) as { key: string }[];
        if (!existing.some((folder) => folder.key === here)) {
          await client.action(dash.library.files.createFolder, {
            organizationId,
            prefix: parent,
            name,
          });
          made.push(here);
        }
        parent = here;
      }
      return { folder: target, made };
    } catch (caught) {
      throw new Error(plainError(caught));
    }
  },
});

export const moveFiles = createTool({
  id: "move_files",
  description:
    "Move files (by the keys list_folder gave) into a folder of the team's storage. Make the folder first with make_folder if it does not exist. Anything that pointed at a file, such as an upload or a watched folder, follows it. A file moved into a folder that a switched-on automation watches starts that automation.",
  inputSchema: z.object({ keys: z.array(z.string().min(1)).min(1).max(50), toFolder: folderPath }),
  outputSchema: z.object({ folder: z.string(), moved: z.number(), leftBehind: z.number() }),
  execute: async ({ keys, toFolder }, ctx) => {
    const { client, session } = dashFor(userOf(ctx));
    if (!session.organizationId) throw new Error("No team is open on the dashboard.");
    const folder = folderKey(toFolder);
    try {
      const result = (await client.action(dash.library.files.move, {
        organizationId: session.organizationId,
        keys,
        toFolder: folder,
      })) as { moved: number; leftBehind: number };
      return { folder, ...result };
    } catch (caught) {
      throw new Error(plainError(caught));
    }
  },
});

export const renameFile = createTool({
  id: "rename_file",
  description:
    "Give one file or folder of the team's storage a new name where it is (key from list_folder). Anything that pointed at it follows it.",
  inputSchema: z.object({ key: z.string().min(1), name: z.string().min(1).max(200) }),
  outputSchema: z.object({ key: z.string(), name: z.string() }),
  execute: async ({ key, name }, ctx) => {
    const { client, session } = dashFor(userOf(ctx));
    if (!session.organizationId) throw new Error("No team is open on the dashboard.");
    try {
      await client.action(dash.library.files.rename, {
        organizationId: session.organizationId,
        key,
        name,
      });
      return { key, name };
    } catch (caught) {
      throw new Error(plainError(caught));
    }
  },
});
