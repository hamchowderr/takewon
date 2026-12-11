// What the browser tests' stand-ins for outside services share: reading a request's body,
// answering with JSON, a sign-in page that signs in at once and sends the person back, and
// a server that answers from tables of routes.
import { createServer } from "node:http";

/** The whole body of a request, as text. */
export function read(request) {
  return new Promise((resolve) => {
    let body = "";
    request.on("data", (chunk) => (body += chunk));
    request.on("end", () => resolve(body));
  });
}

/** Answers with `value` as JSON. */
function send(response, status, value) {
  response.writeHead(status, { "content-type": "application/json" });
  response.end(JSON.stringify(value));
}

/**
 * A sign-in page that signs in at once: sends the person back to `redirect_uri` with a
 * code and the state they came with. Returns the address they were sent back to.
 */
export function signInAtOnce(url, response, code = "stand-in-code") {
  const back = new URL(url.searchParams.get("redirect_uri") ?? "");
  back.searchParams.set("code", code);
  back.searchParams.set("state", url.searchParams.get("state") ?? "");
  response.writeHead(302, { location: back.toString() });
  response.end();
  return back;
}

/** The body of a request read as JSON; {} when it is empty. */
export async function readJson(request) {
  return JSON.parse((await read(request)) || "{}");
}

/**
 * A stand-in server that answers from tables of routes. `exact` is keyed by
 * "METHOD /path", or "* /path" for any method; when none fits, the first of `families`
 * whose `matches(path, method)` is true answers. An answer gets { request, response, url,
 * path } and returns [status, body], or nothing when it answered by itself. Anything
 * else gets `missing`, also [status, body].
 */
export function routeServer(base, { exact = {}, families = [], missing }) {
  const table = new Map(Object.entries(exact));
  const answerFor = (path, method) =>
    table.get(`${method} ${path}`) ??
    table.get(`* ${path}`) ??
    families.find(([matches]) => matches(path, method))?.[1];
  return createServer(async (request, response) => {
    const url = new URL(request.url ?? "/", base);
    const path = url.pathname;
    const answer = answerFor(path, request.method);
    const given = answer ? await answer({ request, response, url, path }) : missing;
    if (given) send(response, ...given);
  });
}
