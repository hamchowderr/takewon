import type { Id } from "../../_generated/dataModel";
import type { QueryCtx } from "../../_generated/server";
import { requireMember } from "../authz";
import { briefOf } from "../library";
import { signAgentToken } from "../../agent/reviewAgent";
import { chaptersOf, fail, takesOf } from "./board";

const SCENES_TIMEOUT_MS = 120_000;

/** What the model is asked about a storyboard: its chapters and numbered lines. */
export async function sceneQuestionFor(ctx: QueryCtx, storyboardId: Id<"storyboards">) {
  const board = await ctx.db.get(storyboardId);
  if (!board) return null;
  const { userId } = await requireMember(ctx, board.organizationId);
  const chapters = await chaptersOf(ctx, board._id);
  const takes = await takesOf(ctx, board._id);
  let number = 0;
  return {
    organizationId: board.organizationId,
    userId,
    name: board.source ?? "A talking video",
    aspect: board.aspect,
    // An upload's storyboard follows that video's brief.
    brief: await briefOf(ctx, board.libraryItemId),
    chapters: chapters.map((chapter) => ({
      _id: chapter._id,
      title: chapter.title,
      lines: takes
        .filter((take) => take.chapterId === chapter._id)
        .map((take) => ({ n: ++number, takeId: take._id, line: take.line.slice(0, 600) })),
    })),
  };
}

type SceneQuestion = NonNullable<Awaited<ReturnType<typeof sceneQuestionFor>>>;

/** Asks the agent how each line is best shown and what each chapter is called. */
export async function askForScenes(question: SceneQuestion): Promise<string> {
  const url = process.env.AGENT_URL;
  const secret = process.env.MASTRA_JWT_SECRET;
  if (!url || !secret) {
    return fail(
      "not_set_up",
      "The agent is not set up on this dashboard yet, and it is what suggests scenes. Whoever runs the dashboard sets AGENT_URL and MASTRA_JWT_SECRET for Convex.",
    );
  }
  let answer: string | null = null;
  try {
    const response = await fetch(new URL("/takewon/scenes", url), {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${await signAgentToken(secret, question.userId)}`,
      },
      body: JSON.stringify({
        organizationId: question.organizationId,
        name: question.name,
        aspect: question.aspect,
        ...(question.brief ? { brief: question.brief } : {}),
        chapters: question.chapters.map((chapter) => ({
          title: chapter.title,
          lines: chapter.lines.map(({ n, line }) => ({ n, line })),
        })),
      }),
      signal: AbortSignal.timeout(SCENES_TIMEOUT_MS),
    });
    const result = (await response.json().catch(() => null)) as { answer?: unknown } | null;
    if (response.ok && typeof result?.answer === "string") answer = result.answer;
  } catch {
    return fail("unreachable", "The agent could not be reached. Try again in a moment.");
  }
  if (!answer) return fail("no_answer", "The agent did not answer. Try again in a moment.");
  return answer;
}
