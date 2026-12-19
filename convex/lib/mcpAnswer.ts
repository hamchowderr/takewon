import { PRODUCT_NAME } from "@takewon/automation-core";
import { internal } from "../_generated/api";
import { type ActionCtx, httpAction } from "../_generated/server";
import { chatgptStepTools } from "./mcpChatgpt";
import { APPS, SKILLS } from "./mcpContent";
import { type McpTool, LEGACY_VERSIONS, MODERN_VERSIONS } from "./mcp/types";
import { handleMcp } from "./mcpServer";
import { mcpResource } from "./agentSignIn";
import { AUTOMATION_TOOLS } from "./mcpToolsAutomations";
import { CONTENT_TOOLS, PROMPTS } from "./mcpToolsContent";
import { CORS, completeFor, dataFor, eventsFor, tasksFor } from "./mcpSession";
import { callTool } from "./mcpCall";
import type { Caller } from "./mcpViews";

const SERVER_INFO = { name: "takewon", title: PRODUCT_NAME, version: "2.0.0" };

const TOOLS: McpTool[] = [...AUTOMATION_TOOLS, ...CONTENT_TOOLS];

const STEP_TOOLS = chatgptStepTools();

/** GET /mcp/server-card: who this server is and where to reach it, for directories. */
export const serverCard = httpAction(async () => {
  const site = (process.env.SITE_URL ?? "").replace(/\/+$/, "");
  const card = {
    $schema: "https://static.modelcontextprotocol.io/schemas/v1/server-card.schema.json",
    name: "com.takewon/takewon",
    title: PRODUCT_NAME,
    version: SERVER_INFO.version,
    description:
      "Your content, social media ready. Build, run and follow your team's content automations (clips, captions, reframing and more) from any AI chat app, and approve what waits for review.",
    ...(site ? { websiteUrl: site } : {}),
    remotes: [
      {
        type: "streamable-http",
        url: mcpResource(),
        supportedProtocolVersions: [...MODERN_VERSIONS, ...LEGACY_VERSIONS],
      },
    ],
  };
  return new Response(JSON.stringify(card, null, 2), {
    headers: {
      "content-type": "application/mcp-server-card+json",
      "cache-control": "public, max-age=3600",
      "access-control-allow-origin": "*",
      "access-control-allow-methods": "GET, OPTIONS",
      "access-control-allow-headers": "Content-Type, If-None-Match",
    },
  });
});

/**
 * GET /.well-known/openai-apps-challenge: the token ChatGPT's app directory asks for to prove the
 * MCP address is ours. Nothing is served until OPENAI_APPS_CHALLENGE is set.
 */
export const openaiAppsChallenge = httpAction(async () => {
  const token = (process.env.OPENAI_APPS_CHALLENGE ?? "").trim();
  if (!token) return new Response("Not found", { status: 404 });
  return new Response(token, {
    headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" },
  });
});

/**
 * One JSON-RPC message in, one answer out, for a caller already identified by its team
 * key or OAuth token (mcpHttp.ts serves POST /mcp).
 */
export async function answerMcp(
  ctx: ActionCtx,
  caller: Caller,
  request: Request,
): Promise<Response> {
  const body = await request.text();
  if (body.length > 200_000) return new Response("Body too large", { status: 413, headers: CORS });
  let message: unknown;
  try {
    message = JSON.parse(body);
  } catch {
    return Response.json(
      { jsonrpc: "2.0", id: null, error: { code: -32700, message: "The body is not JSON." } },
      { status: 400, headers: CORS },
    );
  }
  // Nothing new for a team whose trial is over or that is blocked, and no floods.
  const allowed = await ctx.runMutation(internal.team.access.mcpCall, {
    organizationId: caller.organizationId,
    userId: caller.userId,
  });
  if (!allowed.ok) {
    const id =
      message && typeof message === "object" && "id" in message
        ? (message as { id: unknown }).id
        : null;
    return Response.json(
      { jsonrpc: "2.0", id: id ?? null, error: { code: -32000, message: allowed.message } },
      { status: allowed.reason === "rate_limited" ? 429 : 403, headers: CORS },
    );
  }
  const reply = await handleMcp(message, request.headers, {
    info: SERVER_INFO,
    instructions: INSTRUCTIONS,
    // ChatGPT also gets a tool for each editing step (lib/mcpChatgpt.ts).
    tools: caller.chatgpt ? [...TOOLS, ...STEP_TOOLS] : TOOLS,
    apps: APPS,
    skills: SKILLS,
    prompts: PROMPTS,
    call: (name, args, context) => callTool(ctx, caller, name, args, context),
    tasks: tasksFor(ctx, caller),
    data: dataFor(ctx, caller),
    complete: completeFor(ctx, caller),
    events: eventsFor(ctx, caller),
  });
  if (!reply.body) return new Response(null, { status: 202, headers: CORS });
  return Response.json(reply.body, { status: reply.status, headers: CORS });
}

/** GET /mcp: this server keeps no stream open, as the MCP spec allows. */
export const noStream = httpAction(
  async () =>
    new Response("This MCP server answers POST requests only.", {
      status: 405,
      headers: { allow: "POST" },
    }),
);

const INSTRUCTIONS =
  "This is takewon, a content automation dashboard. Each automation is a set of plain steps (cut clips, add captions, reframe, and so on) that runs by itself on the team's own toolkit, with no AI per video unless it has an Agent step, which has the team's agent pick, write or decide. takewon edits videos, images and audio the team already has: it does not make new video, images, voices or music from a text prompt, and it does not post to social networks. When asked for either, say so plainly instead of offering a workaround. Read the content-automations skill before building. list_automations and describe_automation show what the team has; create_automation and change_automation build (changes are kept as a draft until publish_automation makes them live); switch_automation switches one on or off; start_automation runs one on an upload or a file link; check_run shows how a run is going and the files it made. list_approvals shows what waits for someone to approve, and decide_approval approves it or sends it back when the person asks you to. A chain of linked automations can be one workflow (set_up_workflow) with a single review before its files go out. A project's storyboard plans its video line by line: read_storyboard reads it, write_storyboard writes it from a script or a transcript you have read, storyboard_from_upload adds the lines said in an upload, match_storyboard_takes puts recorded takes in by what was said, and make_storyboard_video makes it into one finished video. make_carousel draws an Instagram or LinkedIn carousel from slides you write, in the team's brand, and check_carousel says when it is in the Library. search_styles finds effects, caption looks, transitions, sounds and kits in the team's Style Library with when to use each (get_style reads one in full); suggest by those, never by guessing. preview_style draws an effect on 6 seconds of the team's newest video, and check_style_preview gives the video once it is ready. When nothing fits, draft_style saves an HTML graphic template you write (a title card, lower third and so on, with fields the team fills in) as a draft that a team owner or admin approves on the Effects page, and draft_edit_style saves a whole edit style the person describes (pace, captions, motion style, B-Roll, colour, sound) the same way.";
