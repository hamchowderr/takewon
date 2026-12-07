import { registerApiRoute } from "@mastra/core/server";
import type { Context } from "hono";
import { RequestContext } from "@mastra/core/request-context";
import { z } from "zod";
import { env } from "../../lib/env";
import { resourceIdOf } from "../routes/resource";
import { builtInSkillSummaries } from "../lib/agent-skills";
import { addTeamPage, agentKnowledge, newPage } from "./agent-knowledge";
import { reviewAgent } from "../agents/review";
import { LOOK_WATCHES, lookAgent, lookPrompt, lookRequest, lookWatchesVideo } from "./look";
import { MODEL_ALLOWLIST } from "../lib/model-allowlist";
import {
  dashboardUsage,
  momentsAgent,
  momentsMessage,
  momentsRequest,
  PICK_MODEL,
  pickModel,
} from "./moments";
import {
  batchAnswers,
  batchCheck,
  batchModel,
  batchSubmission,
  submitBatch,
} from "./moments-batch";
import { reviewPrompt, reviewQuestion } from "./review";
import {
  findPage,
  findRequest,
  makeTake,
  saveSite,
  siteRequest,
  TakeProblem,
  takeRequest,
} from "./page-recording";
import { scenesAgent, scenesPrompt, scenesRequest } from "./scenes";
import {
  agentStepAgent,
  agentStepMessage,
  agentStepRequest,
  agentStepResume,
  stepMemory,
  agentStepSystem,
  agentStepTracing,
  answerSchema,
  STEP_FALLBACK,
  STEP_MODEL,
  STEP_SKILLS,
  STEP_TOOLS,
} from "./agent-step";
import {
  finishSignIn,
  finishSignInRequest,
  SignInProblem,
  startSignIn,
  startSignInRequest,
} from "./sign-ins";
import {
  translateAgent,
  translateModel,
  translatePrompt,
  translateRequest,
  translateWordsAgent,
  translateWordsPrompt,
  translateWordsRequest,
} from "./translate";
import { TEAM_KEY, teamKey } from "./team-key";
import { features } from "../lib/features";
import { agentProfile } from "./profile";
import { personOf, rememberSession, SCREEN_KINDS, sessionOf } from "./session-store";
import { finishJob, jobResult, nextJob } from "./computer-link";

const body = z.object({
  convexToken: z.string().min(20).max(8000),
  organizationId: z.string().max(200).nullish(),
  automationId: z.string().max(200).nullish(),
  screen: z.object({ kind: z.enum(SCREEN_KINDS), id: z.string().min(1).max(200) }).nullish(),
});

/**
 * POST /takewon/session: the dashboard says who is asking and what they have open, just
 * before it forwards a chat request for them (see ./session-store.ts).
 *
 * The person is the signed request's own `sub`, never a field in the body, so a caller
 * can only ever set their own session. That needs MASTRA_JWT_SECRET: without it there
 * is no trusted way to know who a request is for, and the route refuses.
 */
/** The team a request from the dashboard is for, when it says. */
function organizationOf(body: unknown): string | undefined {
  const id = (body as { organizationId?: unknown } | undefined)?.organizationId;
  return typeof id === "string" && id.length > 0 && id.length <= 200 ? id : undefined;
}

/**
 * Runs or resumes an Agent step. A finished run answers `{ answer }`; a run that called
 * one of the dashboard's tools answers `{ paused }` with what it asked for. Its state is
 * kept in the agent server's storage, so it can be resumed after a restart.
 */
async function agentStepHandler(
  c: Context,
  schema: typeof agentStepRequest | typeof agentStepResume,
) {
  if (!resourceIdOf(c)) {
    return c.json({ error: "Set MASTRA_JWT_SECRET on the agent server and the dashboard." }, 401);
  }
  const body = await c.req.json().catch(() => undefined);
  const parsed = schema.safeParse(body);
  if (!parsed.success) return c.json({ error: "invalid body" }, 400);
  const request = parsed.data;
  try {
    const requestContext = new RequestContext();
    const key = await teamKey(organizationOf(body));
    if (key) requestContext.set(TEAM_KEY, key);
    const model =
      request.model && MODEL_ALLOWLIST.has(request.model) ? request.model : env.CHAT_MODEL;
    requestContext.set(STEP_MODEL, model);
    if (request.fallbackModel && MODEL_ALLOWLIST.has(request.fallbackModel)) {
      requestContext.set(STEP_FALLBACK, request.fallbackModel);
    }
    requestContext.set(STEP_SKILLS, request.skills);
    requestContext.set(STEP_TOOLS, request.tools);
    const memory = stepMemory(request, organizationOf(body));
    const options = {
      ...(memory ? { memory } : {}),
      instructions: agentStepSystem(request),
      requestContext,
      maxSteps: request.maxRounds,
      structuredOutput: { schema: answerSchema(request) },
      tracingOptions: agentStepTracing(request),
    };
    const resume = (request as Partial<z.infer<typeof agentStepResume>>).resume;
    const result = resume
      ? await agentStepAgent.resumeGenerate(
          { result: resume.result },
          { ...options, runId: resume.runId, toolCallId: resume.toolCallId },
        )
      : await agentStepAgent.generate(
          [{ role: "user", content: agentStepMessage(request) }],
          options,
        );
    const usage = dashboardUsage(result.usage, result.providerMetadata);
    if (result.finishReason === "suspended") {
      const paused = result.suspendPayload as {
        toolCallId?: string;
        suspendPayload?: { tool?: string; input?: unknown };
      };
      if (!result.runId || !paused?.toolCallId || !paused.suspendPayload?.tool) {
        return c.json({ error: "The agent paused without saying what it waits for." }, 502);
      }
      return c.json({
        paused: {
          runId: result.runId,
          toolCallId: paused.toolCallId,
          tool: paused.suspendPayload.tool,
          input: paused.suspendPayload.input ?? {},
        },
        rounds: result.steps?.length ?? 1,
        model,
        usage,
        ...(result.traceId ? { traceId: result.traceId } : {}),
      });
    }
    if (!result.object) return c.json({ error: "The agent gave no answer." }, 502);
    return c.json({
      answer: result.object,
      rounds: result.steps?.length ?? 1,
      model,
      usage,
      ...(result.traceId ? { traceId: result.traceId } : {}),
    });
  } catch {
    return c.json({ error: "The model did not answer." }, 502);
  }
}

export const createTakewonRoutes = () => [
  // GET /takewon/profile: what this agent has switched on, for Settings → Agent in the
  // dashboard (./profile.ts). Signed like every other call; it holds no secrets.
  registerApiRoute("/takewon/profile", {
    method: "GET",
    handler: async (c) =>
      c.json(
        agentProfile(features, {
          defaultModel: env.CHAT_MODEL,
          studio: env.AGENT_STUDIO,
          builtInSkills: builtInSkillSummaries(),
        }),
      ),
  }),
  // GET /takewon/computer/next: the desktop app's page asks for its next job on the
  // person's computer and waits up to 25 seconds (./computer-link.ts). Signed as the
  // person by the dashboard's proxy, so a page only ever takes its own person's jobs.
  registerApiRoute("/takewon/computer/next", {
    method: "GET",
    handler: async (c) => {
      const userId = resourceIdOf(c);
      if (!userId) {
        return c.json({ error: "Set MASTRA_JWT_SECRET on the agent server and the web app." }, 401);
      }
      const job = await nextJob(userId, undefined, c.req.raw.signal);
      return c.json({ job });
    },
  }),
  // POST /takewon/computer/result: the page's answer to a job it took.
  registerApiRoute("/takewon/computer/result", {
    method: "POST",
    handler: async (c) => {
      const userId = resourceIdOf(c);
      if (!userId) {
        return c.json({ error: "Set MASTRA_JWT_SECRET on the agent server and the web app." }, 401);
      }
      const parsed = jobResult.safeParse(await c.req.json().catch(() => undefined));
      if (!parsed.success) return c.json({ error: "invalid body" }, 400);
      return c.json({ ok: finishJob(userId, parsed.data) });
    },
  }),
  registerApiRoute("/takewon/session", {
    method: "POST",
    handler: async (c) => {
      const userId = resourceIdOf(c);
      if (!userId) {
        return c.json({ error: "Set MASTRA_JWT_SECRET on the agent server and the web app." }, 401);
      }
      const parsed = body.safeParse(await c.req.json().catch(() => undefined));
      if (!parsed.success) return c.json({ error: "invalid body" }, 400);
      rememberSession(userId, {
        convexToken: parsed.data.convexToken,
        organizationId: parsed.data.organizationId ?? null,
        automationId: parsed.data.automationId ?? null,
        screen: parsed.data.screen ?? null,
      });
      return c.json({ ok: true });
    },
  }),
  // POST /takewon/review-reply: Convex asks for the agent's answer to an "@Agent" comment
  // in a review room. Signed like every other call, so only a dashboard holding
  // MASTRA_JWT_SECRET can ask, and the answer goes back in the response for Convex to
  // write: this server never writes to the dashboard for it.
  registerApiRoute("/takewon/review-reply", {
    method: "POST",
    handler: async (c) => {
      if (!resourceIdOf(c)) {
        return c.json(
          { error: "Set MASTRA_JWT_SECRET on the agent server and the dashboard." },
          401,
        );
      }
      const parsed = reviewQuestion.safeParse(await c.req.json().catch(() => undefined));
      if (!parsed.success) return c.json({ error: "invalid body" }, 400);
      const { question, still, frames = null, sense = null } = parsed.data;
      // The still is fetched here and sent as bytes: a toolkit's bucket can be private or
      // on a local network that the model provider cannot reach by URL.
      const [image, sheet] = await Promise.all([
        still ? fetchStill(still) : null,
        frames ? fetchStill(frames) : null,
      ]);
      const prompt = reviewPrompt(question, image !== null, sense, sheet !== null);
      const pictures = [image, sheet].filter((picture) => picture !== null);
      try {
        const result = await reviewAgent.generate([
          {
            role: "user",
            content: pictures.length
              ? [
                  { type: "text", text: prompt },
                  ...pictures.map((picture) => ({
                    type: "image" as const,
                    image: picture.bytes,
                    mediaType: picture.mediaType,
                  })),
                ]
              : prompt,
          },
        ]);
        const answer = result.text.trim();
        if (!answer) return c.json({ error: "empty answer" }, 502);
        return c.json({ answer });
      } catch {
        return c.json({ error: "The model did not answer." }, 502);
      }
    },
  }),
  // POST /takewon/moments: Convex asks for the best moments of a transcript, or its chapters,
  // for the Best Moments and Chapters steps. Signed like the rest; the model's answer goes
  // back as text, which the dashboard reads and checks against the transcript itself.
  registerApiRoute("/takewon/moments", {
    method: "POST",
    handler: async (c) => {
      if (!resourceIdOf(c)) {
        return c.json(
          { error: "Set MASTRA_JWT_SECRET on the agent server and the dashboard." },
          401,
        );
      }
      const body = await c.req.json().catch(() => undefined);
      const parsed = momentsRequest.safeParse(body);
      if (!parsed.success) return c.json({ error: "invalid body" }, 400);
      try {
        // The team's own Anthropic key, when the dashboard says which team and it has one.
        const requestContext = new RequestContext();
        const key = await teamKey(organizationOf(body));
        if (key) requestContext.set(TEAM_KEY, key);
        // The model the team picked in Settings > Agent, when picks can run on it.
        const model = pickModel(parsed.data.model, MODEL_ALLOWLIST);
        requestContext.set(PICK_MODEL, model);
        const result = await momentsAgent.generate([momentsMessage(parsed.data)], {
          requestContext,
        });
        const answer = result.text.trim();
        if (!answer) return c.json({ error: "empty answer" }, 502);
        // What it used, so the dashboard can keep the run under its AI limit.
        return c.json({
          answer,
          model,
          usage: dashboardUsage(result.usage, result.providerMetadata),
        });
      } catch {
        return c.json({ error: "The model did not answer." }, 502);
      }
    },
  }),
  // POST /takewon/agent-step: Convex runs an automation's Agent step. The run's context,
  // the team's instructions and skills and the step's settings all come in the request;
  // the answer goes back in the shape the step asks for. When the agent calls one of the
  // dashboard's tools, the run pauses instead and the reply says what it asked for.
  registerApiRoute("/takewon/agent-step", {
    method: "POST",
    handler: (c) => agentStepHandler(c, agentStepRequest),
  }),
  // POST /takewon/agent-step/resume: the dashboard did what a paused run asked for (ran
  // a step, or a person answered) and the run carries on from where it stopped.
  registerApiRoute("/takewon/agent-step/resume", {
    method: "POST",
    handler: (c) => agentStepHandler(c, agentStepResume),
  }),
  // POST /takewon/scenes: Convex asks, when someone presses "Suggest scenes" on a storyboard,
  // which lines are better shown another way than Full Screen, and a name for each chapter.
  // The answer goes back as text; the dashboard checks it against the storyboard itself.
  registerApiRoute("/takewon/scenes", {
    method: "POST",
    handler: async (c) => {
      if (!resourceIdOf(c)) {
        return c.json(
          { error: "Set MASTRA_JWT_SECRET on the agent server and the dashboard." },
          401,
        );
      }
      const body = await c.req.json().catch(() => undefined);
      const parsed = scenesRequest.safeParse(body);
      if (!parsed.success) return c.json({ error: "invalid body" }, 400);
      try {
        const requestContext = new RequestContext();
        const key = await teamKey(organizationOf(body));
        if (key) requestContext.set(TEAM_KEY, key);
        const result = await scenesAgent.generate(
          [{ role: "user", content: scenesPrompt(parsed.data) }],
          { requestContext },
        );
        const answer = result.text.trim();
        if (!answer) return c.json({ error: "empty answer" }, 502);
        return c.json({
          answer,
          model: env.CHAT_MODEL,
          usage: dashboardUsage(result.usage, result.providerMetadata),
        });
      } catch {
        return c.json({ error: "The model did not answer." }, 502);
      }
    },
  }),
  // POST /takewon/record: Convex asks for one take of a storyboard line marked "Page
  // recording" (./page-recording.ts). With no click path the agent works one out first;
  // either way the steps are played back with recording on, the video goes to the signed
  // link the request carries, and the steps come back so the take can be made again.
  // One at a time: a second request while one is being made is answered 409.
  registerApiRoute("/takewon/record", {
    method: "POST",
    handler: async (c) => {
      if (!resourceIdOf(c)) {
        return c.json(
          { error: "Set MASTRA_JWT_SECRET on the agent server and the dashboard." },
          401,
        );
      }
      const parsed = takeRequest.safeParse(await c.req.json().catch(() => undefined));
      if (!parsed.success) return c.json({ error: "invalid body" }, 400);
      try {
        const take = await makeTake(
          parsed.data,
          await teamKey(parsed.data.organizationId),
          personOf(resourceIdOf(c) ?? ""),
        );
        return c.json(take);
      } catch (caught) {
        if (caught instanceof TakeProblem) {
          return c.json(
            { error: caught.message, code: caught.code },
            caught.code === "busy" ? 409 : 422,
          );
        }
        console.warn("[record] take failed", caught);
        return c.json({ error: "The recording could not be made." }, 502);
      }
    },
  }),
  // POST /takewon/find-page: a "Page recording" take with no address. The agent searches for
  // the page and works out the clicks without recording, and answers the page with a
  // picture of it, so the person checks it before the take is recorded with /takewon/record.
  registerApiRoute("/takewon/find-page", {
    method: "POST",
    handler: async (c) => {
      if (!resourceIdOf(c)) {
        return c.json(
          { error: "Set MASTRA_JWT_SECRET on the agent server and the dashboard." },
          401,
        );
      }
      const parsed = findRequest.safeParse(await c.req.json().catch(() => undefined));
      if (!parsed.success) return c.json({ error: "invalid body" }, 400);
      try {
        return c.json(
          await findPage(
            parsed.data,
            await teamKey(parsed.data.organizationId),
            personOf(resourceIdOf(c) ?? ""),
          ),
        );
      } catch (caught) {
        if (caught instanceof TakeProblem) {
          return c.json({ error: caught.message, code: caught.code }, 422);
        }
        console.warn("[record] finding the page failed", caught);
        return c.json({ error: "The agent could not look for the page." }, 502);
      }
    },
  }),
  // GET /takewon/knowledge/agent-pages: what the agent reads for the team the person has
  // open, for the Agent page's Knowledge tab (./agent-knowledge.ts). POST adds a team page.
  registerApiRoute("/takewon/knowledge/agent-pages", {
    method: "GET",
    handler: async (c) => {
      const teamId = sessionOf(resourceIdOf(c))?.organizationId;
      if (!teamId) return c.json({ error: "Open a team in takewon first." }, 401);
      try {
        return c.json(await agentKnowledge(teamId));
      } catch (caught) {
        console.warn("[knowledge] listing the agent's pages failed", caught);
        return c.json({ error: "Knowledge could not be read." }, 502);
      }
    },
  }),
  registerApiRoute("/takewon/knowledge/agent-pages", {
    method: "POST",
    handler: async (c) => {
      const resourceId = resourceIdOf(c);
      const teamId = sessionOf(resourceId)?.organizationId;
      const person = resourceId ? personOf(resourceId) : null;
      if (!teamId || !person) return c.json({ error: "Open a team in takewon first." }, 401);
      const parsed = newPage.safeParse(await c.req.json().catch(() => undefined));
      if (!parsed.success) return c.json({ error: "A page needs a name and some text." }, 400);
      try {
        return c.json(await addTeamPage(teamId, person, parsed.data));
      } catch (caught) {
        console.warn("[knowledge] adding a team page failed", caught);
        return c.json({ error: "The page could not be kept." }, 502);
      }
    },
  }),
  // POST /takewon/knowledge/site: keeps a site the person gave (setting up, or answering
  // "Which site is this about?" on a take) in Knowledge, so the agent knows it from then
  // on. It goes in the person's own pages; `share` puts it in the team's pages as well.
  registerApiRoute("/takewon/knowledge/site", {
    method: "POST",
    handler: async (c) => {
      const resourceId = resourceIdOf(c);
      if (!resourceId) {
        return c.json(
          { error: "Set MASTRA_JWT_SECRET on the agent server and the dashboard." },
          401,
        );
      }
      const parsed = siteRequest.safeParse(await c.req.json().catch(() => undefined));
      if (!parsed.success) return c.json({ error: "invalid body" }, 400);
      try {
        return c.json({ scopes: await saveSite(parsed.data, personOf(resourceId)) });
      } catch (caught) {
        console.warn("[knowledge] keeping a site failed", caught);
        return c.json({ error: "The site could not be kept." }, 502);
      }
    },
  }),
  // POST /takewon/sign-in/start and /takewon/sign-in/finish: a team saves a sign-in for page
  // recordings (./sign-ins.ts). Start opens a Firecrawl browser on the site for the person
  // to sign in themselves, and answers the link to drive it; finish ends it, which saves it.
  registerApiRoute("/takewon/sign-in/start", {
    method: "POST",
    handler: async (c) => {
      if (!resourceIdOf(c)) {
        return c.json(
          { error: "Set MASTRA_JWT_SECRET on the agent server and the dashboard." },
          401,
        );
      }
      const parsed = startSignInRequest.safeParse(await c.req.json().catch(() => undefined));
      if (!parsed.success) return c.json({ error: "invalid body" }, 400);
      try {
        return c.json(await startSignIn(parsed.data));
      } catch (caught) {
        const message =
          caught instanceof SignInProblem ? caught.message : "Firecrawl did not open a browser.";
        return c.json({ error: message }, 502);
      }
    },
  }),
  registerApiRoute("/takewon/sign-in/finish", {
    method: "POST",
    handler: async (c) => {
      if (!resourceIdOf(c)) {
        return c.json(
          { error: "Set MASTRA_JWT_SECRET on the agent server and the dashboard." },
          401,
        );
      }
      const parsed = finishSignInRequest.safeParse(await c.req.json().catch(() => undefined));
      if (!parsed.success) return c.json({ error: "invalid body" }, 400);
      try {
        await finishSignIn(parsed.data);
        return c.json({ ok: true });
      } catch (caught) {
        const message =
          caught instanceof SignInProblem ? caught.message : "Firecrawl did not save the sign-in.";
        return c.json({ error: message }, 502);
      }
    },
  }),
  // POST /takewon/translate: Convex asks for a batch of a video's subtitle lines in another
  // language, once per video and language. The lines go back as the model wrote them;
  // the dashboard checks there is one for each line it sent.
  registerApiRoute("/takewon/translate", {
    method: "POST",
    handler: async (c) => {
      if (!resourceIdOf(c)) {
        return c.json(
          { error: "Set MASTRA_JWT_SECRET on the agent server and the dashboard." },
          401,
        );
      }
      const body = await c.req.json().catch(() => undefined);
      const parsed = translateRequest.safeParse(body);
      if (!parsed.success) return c.json({ error: "invalid body" }, 400);
      try {
        const requestContext = new RequestContext();
        const key = await teamKey(organizationOf(body));
        if (key) requestContext.set(TEAM_KEY, key);
        const result = await translateAgent.generate(
          [{ role: "user", content: translatePrompt(parsed.data) }],
          { requestContext },
        );
        const answer = result.text.trim();
        if (!answer) return c.json({ error: "empty answer" }, 502);
        return c.json({
          answer,
          model: translateModel(),
          usage: dashboardUsage(result.usage, result.providerMetadata),
        });
      } catch {
        return c.json({ error: "The model did not answer." }, 502);
      }
    },
  }),
  // POST /takewon/translate-words: Convex asks, once per video and language, for translated
  // captions where each translated word names the spoken words it stands for, so the
  // dashboard can light it up as the speaker says it (Caption video with a language).
  registerApiRoute("/takewon/translate-words", {
    method: "POST",
    handler: async (c) => {
      if (!resourceIdOf(c)) {
        return c.json(
          { error: "Set MASTRA_JWT_SECRET on the agent server and the dashboard." },
          401,
        );
      }
      const body = await c.req.json().catch(() => undefined);
      const parsed = translateWordsRequest.safeParse(body);
      if (!parsed.success) return c.json({ error: "invalid body" }, 400);
      try {
        const requestContext = new RequestContext();
        const key = await teamKey(organizationOf(body));
        if (key) requestContext.set(TEAM_KEY, key);
        const result = await translateWordsAgent.generate(
          [{ role: "user", content: translateWordsPrompt(parsed.data) }],
          { requestContext },
        );
        const answer = result.text.trim();
        if (!answer) return c.json({ error: "empty answer" }, 502);
        return c.json({
          answer,
          model: translateModel(),
          usage: dashboardUsage(result.usage, result.providerMetadata),
        });
      } catch {
        return c.json({ error: "The model did not answer." }, 502);
      }
    },
  }),
  // POST /takewon/look: Convex asks, once, what a sample video looks like, for Settings →
  // Looks. The sheet of frames is fetched here and sent as bytes, like a review still.
  // Without it there is nothing to see, so the route says so rather than guess.
  registerApiRoute("/takewon/look", {
    method: "POST",
    handler: async (c) => {
      if (!resourceIdOf(c)) {
        return c.json(
          { error: "Set MASTRA_JWT_SECRET on the agent server and the dashboard." },
          401,
        );
      }
      const body = await c.req.json().catch(() => undefined);
      const parsed = lookRequest.safeParse(body);
      if (!parsed.success) return c.json({ error: "invalid body" }, 400);
      // A model that watches video gets the small copy; without one, or without the copy,
      // the model reads the sheet of frames.
      const video =
        lookWatchesVideo() && parsed.data.video ? await fetchClip(parsed.data.video) : null;
      const sheet = video ? null : await fetchStill(parsed.data.sheet);
      if (!video && !sheet) return c.json({ error: "The frames could not be fetched." }, 502);
      try {
        const requestContext = new RequestContext();
        const key = await teamKey(organizationOf(body));
        if (key) requestContext.set(TEAM_KEY, key);
        if (video) requestContext.set(LOOK_WATCHES, true);
        const seen = video
          ? { type: "file" as const, data: video, mediaType: "video/mp4" }
          : { type: "image" as const, image: sheet!.bytes, mediaType: sheet!.mediaType };
        const result = await lookAgent.generate(
          [
            {
              role: "user",
              content: [{ type: "text", text: lookPrompt(parsed.data, Boolean(video)) }, seen],
            },
          ],
          { requestContext },
        );
        const answer = result.text.trim();
        if (!answer) return c.json({ error: "empty answer" }, 502);
        return c.json({ answer });
      } catch {
        return c.json({ error: "The model did not answer." }, 502);
      }
    },
  }),
  // POST /takewon/moments/batch: the same questions for a run nobody is watching, sent to
  // Anthropic as one batch at half the price (./moments-batch.ts). Answers { batchId }, or
  // 409 when this server cannot batch, and then Convex asks POST /takewon/moments instead.
  registerApiRoute("/takewon/moments/batch", {
    method: "POST",
    handler: async (c) => {
      if (!resourceIdOf(c)) {
        return c.json(
          { error: "Set MASTRA_JWT_SECRET on the agent server and the dashboard." },
          401,
        );
      }
      const model = batchModel();
      if (!model) return c.json({ error: "This agent server cannot send batches." }, 409);
      const body = await c.req.json().catch(() => undefined);
      const parsed = batchSubmission.safeParse(body);
      if (!parsed.success) return c.json({ error: "invalid body" }, 400);
      try {
        const key = await teamKey(organizationOf(body));
        return c.json({ batchId: await submitBatch(model, parsed.data.requests, key) });
      } catch {
        return c.json({ error: "The batch could not be sent." }, 502);
      }
    },
  }),
  // POST /takewon/moments/batch/answers: { batchId } → { pending: true } while it works, then
  // { answers: [{ id, answer } | { id, error }] }.
  registerApiRoute("/takewon/moments/batch/answers", {
    method: "POST",
    handler: async (c) => {
      if (!resourceIdOf(c)) {
        return c.json(
          { error: "Set MASTRA_JWT_SECRET on the agent server and the dashboard." },
          401,
        );
      }
      if (!batchModel()) return c.json({ error: "This agent server cannot send batches." }, 409);
      const body = await c.req.json().catch(() => undefined);
      const parsed = batchCheck.safeParse(body);
      if (!parsed.success) return c.json({ error: "invalid body" }, 400);
      try {
        // Read with the key it was sent with: the team's own, when it has one.
        const key = await teamKey(organizationOf(body));
        const answers = await batchAnswers(parsed.data.batchId, key);
        return c.json(answers ? { answers } : { pending: true });
      } catch {
        return c.json({ error: "The batch could not be read." }, 502);
      }
    },
  }),
];

const STILL_LIMIT = 5_000_000;
/** The copy the toolkit makes is a few megabytes; a model takes up to 20 inline. */
const CLIP_LIMIT = 20_000_000;

/** The small copy of a sample as bytes, or null, and then the sheet is read instead. */
async function fetchClip(url: string): Promise<Uint8Array | null> {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(60_000) });
    const type = response.headers.get("content-type")?.split(";")[0].trim() ?? "";
    if (
      !response.ok ||
      !/^(video\/mp4|application\/octet-stream|binary\/octet-stream)$/.test(type)
    ) {
      return null;
    }
    const bytes = new Uint8Array(await response.arrayBuffer());
    return bytes.length > 0 && bytes.length <= CLIP_LIMIT ? bytes : null;
  } catch {
    return null;
  }
}

/** The still as bytes, or null when it cannot be had; the answer can do without it. */
async function fetchStill(url: string): Promise<{ bytes: Uint8Array; mediaType: string } | null> {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(20_000) });
    const mediaType = response.headers.get("content-type")?.split(";")[0].trim() ?? "";
    if (!response.ok || !/^image\/(jpeg|png|webp|gif)$/.test(mediaType)) return null;
    const bytes = new Uint8Array(await response.arrayBuffer());
    return bytes.length > 0 && bytes.length <= STILL_LIMIT ? { bytes, mediaType } : null;
  } catch {
    return null;
  }
}
