// A stand-in for OpenAI's Sign in with ChatGPT, for the browser tests and local runs: the
// sign-in page (which signs in at once and sends the person back with a code and the
// client id it issued), the token, revoke and model-list requests. Nothing here is used by
// the product.
import { createServer } from "node:http";

export const CHATGPT_PORT = 8776;
const BASE = `http://127.0.0.1:${CHATGPT_PORT}`;
const ISSUED = "oaiapp_stand_in";

const b64 = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");

function read(request) {
  return new Promise((resolve) => {
    let body = "";
    request.on("data", (chunk) => (body += chunk));
    request.on("end", () => resolve(body));
  });
}

function send(response, status, value) {
  response.writeHead(status, { "content-type": "application/json" });
  response.end(JSON.stringify(value));
}

// The nonce each code was asked with, so the ID token carries it back.
const nonces = new Map();
let issued = 0;

const server = createServer(async (request, response) => {
  const url = new URL(request.url ?? "/", BASE);
  if (url.pathname === "/health") return send(response, 200, { ok: true });
  if (url.pathname === "/api/accounts/authorize") {
    const code = `stand-in-code-${++issued}`;
    nonces.set(code, url.searchParams.get("nonce") ?? "");
    const back = new URL(url.searchParams.get("redirect_uri") ?? "");
    back.searchParams.set("code", code);
    back.searchParams.set("scope", url.searchParams.get("scope") ?? "");
    back.searchParams.set("state", url.searchParams.get("state") ?? "");
    if (url.searchParams.get("client_id") === "dynamic_agent_client") {
      back.searchParams.set("client_id", ISSUED);
    }
    response.writeHead(302, { location: back.toString() });
    return response.end();
  }
  if (url.pathname === "/api/accounts/oauth/token" && request.method === "POST") {
    const form = new URLSearchParams(await read(request));
    const now = Math.floor(Date.now() / 1000);
    const nonce = nonces.get(form.get("code") ?? "") ?? "";
    return send(response, 200, {
      access_token: `stand-in-access-${++issued}`,
      refresh_token: `stand-in-refresh-${issued}`,
      id_token: `${b64({ alg: "none" })}.${b64({
        iss: "https://auth.openai.com",
        aud: form.get("client_id"),
        sub: "stand-in-user",
        email: "rosa@harbour.test",
        exp: now + 3600,
        iat: now,
        nonce,
      })}.`,
      token_type: "Bearer",
      expires_in: 3600,
      scope: "openid profile email offline_access resource.invoke chatgpt.tokens.use.direct",
    });
  }
  if (url.pathname === "/.well-known/openid-configuration") {
    return send(response, 200, { revocation_endpoint: `${BASE}/api/accounts/oauth/revoke` });
  }
  if (url.pathname === "/api/accounts/oauth/revoke") {
    response.writeHead(200);
    return response.end();
  }
  if (url.pathname === "/v1/models") {
    return send(response, 200, {
      data: [
        { slug: "gpt-6.2-sol", display_name: "GPT-6.2", visibility: "list" },
        { slug: "gpt-6.1-sol", display_name: "GPT-6.1", visibility: "list" },
      ],
    });
  }
  send(response, 404, { error: "not here" });
});

server.listen(CHATGPT_PORT, "127.0.0.1");
