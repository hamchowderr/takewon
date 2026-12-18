import type { Mastra } from "@mastra/core";
import type { RequestContext } from "@mastra/core/request-context";
import { resolveInstructionBlocks } from "@mastra/editor";

/**
 * The instructions last published for an agent in Studio's Editor, or undefined when
 * nobody has published any.
 *
 * Mastra applies Editor overrides only when an agent is looked up by version (Studio's
 * own chat, experiments). The AgentController holds the code-defined agent, so without
 * this the app's chat would never see a published edit. The chat agent's instructions
 * call this each turn, so publishing in Studio changes the next turn, and a draft never
 * reaches anyone.
 *
 * Instruction blocks (prompt blocks with display conditions and {{values}}) resolve
 * against the turn's request context, the same way the Editor resolves them. Any
 * failure here falls back to the code's own instructions rather than stopping the turn.
 */
export async function publishedInstructions(
  mastra: Mastra | undefined,
  agentId: string,
  requestContext: Pick<RequestContext, "toJSON">,
): Promise<string | undefined> {
  if (!mastra?.getEditor()) return undefined;
  const storage = mastra.getStorage();
  if (!storage) return undefined;
  try {
    const agents = await storage.getStore("agents");
    const stored = await agents?.getByIdResolved(agentId, { status: "published" });
    if (!stored?.activeVersionId) return undefined;
    const { instructions } = stored;
    if (instructions == null) return undefined;
    if (typeof instructions === "string") return instructions.trim() ? instructions : undefined;
    const promptBlocksStorage = await storage.getStore("promptBlocks");
    if (!promptBlocksStorage) return undefined;
    const text = await resolveInstructionBlocks(instructions, requestContext.toJSON(), {
      promptBlocksStorage,
    });
    return text.trim() ? text : undefined;
  } catch (error) {
    mastra
      .getLogger()
      ?.warn("Could not read the instructions published in Studio", { agentId, error });
    return undefined;
  }
}
