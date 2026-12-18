import { internal } from "../../_generated/api";
import type { Id } from "../../_generated/dataModel";
import { httpAction } from "../../_generated/server";
import { keepEnds, toolkitMessageText } from "../toolkitMessage";
import { hookTokenOf, MAX_HOOK_KEY } from "../hooks";
import type { HttpRouter } from "convex/server";

/** Where a caller reads how a run it started is going, with the same token. */
function statusUrl(url: URL, runId: string): string {
  const status = new URL("/automations/hook/run", url.origin);
  status.searchParams.set("id", url.searchParams.get("id") ?? "");
  status.searchParams.set("run", runId);
  return status.toString();
}

export function automationRoutes(http: HttpRouter): void {
  // The toolkit posts each job's result here. The URL carries the job id and a random
  // per-job token, so only the toolkit that was handed this URL can report on the job.
  http.route({
    path: "/toolkit/webhook",
    method: "POST",
    handler: httpAction(async (ctx, request) => {
      const url = new URL(request.url);
      const jobId = url.searchParams.get("job");
      const token = url.searchParams.get("token");
      if (!jobId || !token) return new Response("Missing job or token", { status: 400 });

      let payload: { code?: number; response?: unknown; message?: unknown };
      try {
        payload = await request.json();
      } catch {
        return new Response("Body must be JSON", { status: 400 });
      }

      const ok = payload.code === 200;
      let outcome: "recorded" | "ignored" | "forbidden";
      try {
        outcome = await ctx.runMutation(internal.automations.jobs.finish, {
          jobId: jobId as Id<"jobs">,
          token,
          ok,
          result: ok ? payload.response : undefined,
          error: ok ? undefined : keepEnds(toolkitMessageText(payload.message)),
        });
      } catch {
        // A job id that is not an id at all.
        return new Response("Unknown job", { status: 404 });
      }
      if (outcome === "forbidden") return new Response("Wrong token", { status: 403 });
      return new Response(null, { status: 204 });
    }),
  });

  // Starts an automation whose trigger is "webhook". The address carries the automation's
  // id and its secret token. A JSON body is optional; "file_url" in it becomes the file
  // the run works on, and the rest of the body is kept with the run for its steps.
  http.route({
    path: "/automations/hook",
    method: "POST",
    handler: httpAction(async (ctx, request) => {
      const url = new URL(request.url);
      const automationId = url.searchParams.get("id");
      const token = hookTokenOf(request, url);
      if (!automationId || !token) return new Response("Missing id or token", { status: 400 });
      const key = request.headers.get("idempotency-key")?.trim() || undefined;
      if (key !== undefined && key.length > MAX_HOOK_KEY) {
        return new Response(`Idempotency-Key can be at most ${MAX_HOOK_KEY} characters`, {
          status: 400,
        });
      }

      let body: unknown = {};
      const text = await request.text();
      if (text.length > 100_000) return new Response("Body too large", { status: 413 });
      if (text.trim() !== "") {
        try {
          body = JSON.parse(text);
        } catch {
          return new Response("Body must be JSON", { status: 400 });
        }
        if (body === null || typeof body !== "object" || Array.isArray(body)) {
          return new Response("Body must be a JSON object", { status: 400 });
        }
      }

      const result = await ctx.runMutation(internal.automations.automations.startFromHook, {
        automationId,
        token,
        body,
        ...(key !== undefined ? { key } : {}),
      });
      switch (result.outcome) {
        case "started":
          return Response.json(
            { run_id: result.runId, status_url: statusUrl(url, result.runId) },
            {
              status: 202,
            },
          );
        case "repeat":
          // The same call again: the run it started the first time, not a second one.
          return Response.json(
            { run_id: result.runId, status_url: statusUrl(url, result.runId), repeat: true },
            { status: 200 },
          );
        case "forbidden":
          return new Response("Wrong token", { status: 403 });
        case "off":
          return new Response("This automation is switched off", { status: 409 });
        case "invalid":
          return new Response(result.message, { status: 422 });
        default:
          return new Response("Unknown automation", { status: 404 });
      }
    }),
  });

  // How a run a webhook started is going, and its finished files once it is done. The
  // caller proves it holds the automation's token, as when it started the run.
  http.route({
    path: "/automations/hook/run",
    method: "GET",
    handler: httpAction(async (ctx, request) => {
      const url = new URL(request.url);
      const automationId = url.searchParams.get("id");
      const runId = url.searchParams.get("run");
      const token = hookTokenOf(request, url);
      if (!automationId || !runId || !token) {
        return new Response("Missing id, run or token", { status: 400 });
      }
      const answer = await ctx.runQuery(internal.automations.hooks.runForCaller, {
        automationId,
        runId,
        token,
      });
      if (answer === "forbidden") return new Response("Wrong token", { status: 403 });
      if (answer === null) return new Response("Unknown run", { status: 404 });
      return Response.json(answer);
    }),
  });
}
