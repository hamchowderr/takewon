import type { Agent } from "@mastra/core/agent";
import { RequestContext } from "@mastra/core/request-context";
import { registerApiRoute } from "@mastra/core/server";
import type { Context } from "hono";
import type { z } from "zod";
import { resourceIdOf } from "../routes/resource";
import { dashboardUsage } from "./moments";
import { TEAM_KEY, teamKey } from "./team-key";

/** What every signed /takewon route answers when the agent server cannot check signatures. */
export function unsigned(c: Context) {
  return c.json({ error: "Set MASTRA_JWT_SECRET on the agent server and the dashboard." }, 401);
}

/** The team a request from the dashboard is for, when it says. */
export function organizationOf(body: unknown): string | undefined {
  const id = (body as { organizationId?: unknown } | undefined)?.organizationId;
  return typeof id === "string" && id.length > 0 && id.length <= 200 ? id : undefined;
}

/**
 * A signed request's body, checked against `schema`. Answers the refusal instead when the
 * request is not signed or the body does not fit.
 */
export async function readRequest<T extends z.ZodType>(
  c: Context,
  schema: T,
): Promise<{ body: unknown; data: z.infer<T> } | { refusal: Response }> {
  if (!resourceIdOf(c)) return { refusal: unsigned(c) };
  const body = await c.req.json().catch(() => undefined);
  const parsed = schema.safeParse(body);
  if (!parsed.success) return { refusal: c.json({ error: "invalid body" }, 400) };
  return { body, data: parsed.data };
}

/** A request context carrying the team's own Anthropic key, when the team has one. */
export async function teamContext(body: unknown): Promise<RequestContext> {
  const requestContext = new RequestContext();
  const key = await teamKey(organizationOf(body));
  if (key) requestContext.set(TEAM_KEY, key);
  return requestContext;
}

type Messages = Parameters<Agent["generate"]>[0];

/**
 * A signed route where Convex asks one agent one question and gets its answer back as
 * text, with the model and what it used, so the dashboard can keep the run under its AI
 * limit. The dashboard checks the answer itself.
 */
export function askRoute<T extends z.ZodType>(
  path: string,
  ask: {
    request: T;
    agent: Agent;
    messages: (data: z.infer<T>) => Messages;
    /** The model that answers, as the dashboard records it. */
    model: (data: z.infer<T>) => string;
    /** Anything more the agent reads from the request context. */
    prepare?: (context: RequestContext, model: string) => void;
  },
) {
  return registerApiRoute(path, {
    method: "POST",
    handler: async (c) => {
      const read = await readRequest(c, ask.request);
      if ("refusal" in read) return read.refusal;
      try {
        const requestContext = await teamContext(read.body);
        const model = ask.model(read.data);
        ask.prepare?.(requestContext, model);
        const result = await ask.agent.generate(ask.messages(read.data), { requestContext });
        const answer = result.text.trim();
        if (!answer) return c.json({ error: "empty answer" }, 502);
        return c.json({
          answer,
          model,
          usage: dashboardUsage(result.usage, result.providerMetadata),
        });
      } catch {
        return c.json({ error: "The model did not answer." }, 502);
      }
    },
  });
}

const STILL_LIMIT = 5_000_000;
/** The copy the toolkit makes is a few megabytes; a model takes up to 20 inline. */
const CLIP_LIMIT = 20_000_000;

/** The small copy of a sample as bytes, or null, and then the sheet is read instead. */
export async function fetchClip(url: string): Promise<Uint8Array | null> {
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
export async function fetchStill(
  url: string,
): Promise<{ bytes: Uint8Array; mediaType: string } | null> {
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
