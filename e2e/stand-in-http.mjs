// What the browser tests' stand-ins for outside services share: reading a request's body,
// answering with JSON, and a sign-in page that signs in at once and sends the person back.

/** The whole body of a request, as text. */
export function read(request) {
  return new Promise((resolve) => {
    let body = "";
    request.on("data", (chunk) => (body += chunk));
    request.on("end", () => resolve(body));
  });
}

/** Answers with `value` as JSON. */
export function send(response, status, value) {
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
