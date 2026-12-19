import { internal } from "../../_generated/api";
import { httpAction } from "../../_generated/server";
import { hmacHex, sameSecret } from "../hmac";
import { hasBetaSecret, readBetaSignUp } from "../betaSignUp";
import type { HttpRouter } from "convex/server";

// One-click unsubscribe (email.unsubscribe). Opening the link shows a page with one
// button, so a mail scanner that follows links changes nothing; the button, and a mail
// app's own Unsubscribe button (RFC 8058, a POST), switch the email off.
function unsubscribePage(title: string, body: string, form?: string): Response {
  const escape = (text: string) =>
    text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escape(title)}</title></head><body style="margin:0;padding:48px 16px;background:#f4f4f7;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#0b0b12;"><div style="max-width:480px;margin:0 auto;background:#fff;border-radius:16px;padding:32px;"><h1 style="margin:0 0 12px;font-size:22px;">${escape(title)}</h1><p style="margin:0 0 20px;font-size:15px;line-height:1.6;color:#4f5260;">${escape(body)}</p>${form ?? ""}</div></body></html>`;
  return new Response(html, {
    status: 200,
    headers: { "Content-Type": "text/html; charset=utf-8" },
  });
}

// Product news (news.ts). The unsubscribe link in every newsletter, the confirmation link
// a website sign-up gets, and the address the website's newsletter box posts to. Opening
// a link shows a page with one button, so a mail scanner that follows links changes
// nothing.
function hiddenTokenForm(token: string, label: string): string {
  const value = token.replace(/&/g, "&amp;").replace(/"/g, "&quot;");
  return `<form method="post"><input type="hidden" name="token" value="${value}"><button type="submit" style="background:#5b3df5;color:#fff;border:0;border-radius:10px;padding:12px 20px;font-size:15px;font-weight:600;cursor:pointer;">${label}</button></form>`;
}

async function tokenOf(request: Request): Promise<{ token: string; oneClick: boolean }> {
  let token = new URL(request.url).searchParams.get("token") ?? "";
  let oneClick = false;
  if ((request.headers.get("content-type") ?? "").includes("form")) {
    const form = await request.formData();
    oneClick = form.get("List-Unsubscribe") === "One-Click";
    const fromForm = form.get("token");
    if (typeof fromForm === "string" && fromForm) token = fromForm;
  }
  return { token, oneClick };
}

/** Websites allowed to post to the newsletter box from a browser (NEWS_SIGNUP_ORIGINS). */
function newsOrigin(request: Request): string | null {
  const origin = request.headers.get("origin");
  if (!origin) return null;
  const allowed = (process.env.NEWS_SIGNUP_ORIGINS ?? "")
    .split(",")
    .map((entry) => entry.trim().replace(/\/+$/, ""))
    .filter(Boolean);
  return allowed.includes(origin) ? origin : null;
}

function newsCors(origin: string | null): Record<string, string> {
  return origin
    ? {
        "Access-Control-Allow-Origin": origin,
        "Access-Control-Allow-Methods": "POST, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type",
        Vary: "Origin",
      }
    : {};
}

export function emailRoutes(http: HttpRouter): void {
  http.route({
    path: "/email/unsubscribe",
    method: "GET",
    handler: httpAction(async (_ctx, request) => {
      const token = new URL(request.url).searchParams.get("token") ?? "";
      const value = token.replace(/&/g, "&amp;").replace(/"/g, "&quot;");
      return unsubscribePage(
        "Unsubscribe",
        "Stop getting these emails? You still see this news under the bell in the app, and you can switch emails back on in your notification settings.",
        `<form method="post"><input type="hidden" name="token" value="${value}"><button type="submit" style="background:#5b3df5;color:#fff;border:0;border-radius:10px;padding:12px 20px;font-size:15px;font-weight:600;cursor:pointer;">Unsubscribe</button></form>`,
      );
    }),
  });

  http.route({
    path: "/email/unsubscribe",
    method: "POST",
    handler: httpAction(async (ctx, request) => {
      const url = new URL(request.url);
      let token = url.searchParams.get("token") ?? "";
      const type = request.headers.get("content-type") ?? "";
      let oneClick = false;
      if (type.includes("form")) {
        const form = await request.formData();
        oneClick = form.get("List-Unsubscribe") === "One-Click";
        const fromForm = form.get("token");
        if (typeof fromForm === "string" && fromForm) token = fromForm;
      }
      const done = await ctx.runMutation(internal.team.email.unsubscribe, { token });
      if (oneClick)
        return new Response(done ? "Unsubscribed" : "Unknown link", { status: done ? 200 : 400 });
      if (!done) {
        return unsubscribePage(
          "That link didn't work",
          "Change which emails you get in the app, under Settings, Notifications.",
        );
      }
      return unsubscribePage(
        "You're unsubscribed",
        done.title
          ? `You won't get emails for "${done.title}" any more. Switch them back on any time in your notification settings.`
          : "You won't get any more alert or summary emails from this team. Switch them back on any time in your notification settings.",
      );
    }),
  });

  http.route({
    path: "/email/news/unsubscribe",
    method: "GET",
    handler: httpAction(async (_ctx, request) =>
      unsubscribePage(
        "Unsubscribe from product news",
        "Stop getting product news emails? Emails about your account, like password resets, still come.",
        hiddenTokenForm(new URL(request.url).searchParams.get("token") ?? "", "Unsubscribe"),
      ),
    ),
  });

  http.route({
    path: "/email/news/unsubscribe",
    method: "POST",
    handler: httpAction(async (ctx, request) => {
      const { token, oneClick } = await tokenOf(request);
      const done = await ctx.runMutation(internal.team.news.unsubscribe, { token });
      if (oneClick)
        return new Response(done ? "Unsubscribed" : "Unknown link", { status: done ? 200 : 400 });
      if (!done)
        return unsubscribePage(
          "That link didn't work",
          "Write to us and we'll take you off the list.",
        );
      return unsubscribePage(
        "You're unsubscribed",
        `${done} won't get product news any more. If you have an account, you can switch it back on in Settings, Notifications.`,
      );
    }),
  });

  http.route({
    path: "/email/news/confirm",
    method: "GET",
    handler: httpAction(async (_ctx, request) =>
      unsubscribePage(
        "Confirm product news",
        "Click below and we'll send the occasional email about new features and tips. You can stop any time.",
        hiddenTokenForm(
          new URL(request.url).searchParams.get("token") ?? "",
          "Yes, send me product news",
        ),
      ),
    ),
  });

  http.route({
    path: "/email/news/confirm",
    method: "POST",
    handler: httpAction(async (ctx, request) => {
      const { token } = await tokenOf(request);
      const userAgent = request.headers.get("user-agent");
      const done = await ctx.runMutation(internal.team.news.confirm, {
        token,
        ...(userAgent ? { userAgent } : {}),
      });
      if (!done)
        return unsubscribePage(
          "That link has expired",
          "Sign up again on the website and we'll send a fresh link.",
        );
      return unsubscribePage(
        "You're in",
        `${done} will get product news. Every email has a link to stop.`,
      );
    }),
  });

  http.route({
    path: "/email/news/subscribe",
    method: "OPTIONS",
    handler: httpAction(async (_ctx, request) => {
      const origin = newsOrigin(request);
      return new Response(null, { status: origin ? 204 : 403, headers: newsCors(origin) });
    }),
  });

  http.route({
    path: "/email/news/subscribe",
    method: "POST",
    handler: httpAction(async (ctx, request) => {
      const origin = newsOrigin(request);
      const isForm = (request.headers.get("content-type") ?? "").includes("form");
      let email = "";
      let trap = "";
      try {
        if (isForm) {
          const form = await request.formData();
          email = String(form.get("email") ?? "");
          trap = String(form.get("website") ?? "");
        } else {
          const body = (await request.json()) as { email?: unknown; website?: unknown };
          email = typeof body.email === "string" ? body.email : "";
          trap = typeof body.website === "string" ? body.website : "";
        }
      } catch {
        email = "";
      }
      const userAgent = request.headers.get("user-agent");
      // A filled-in hidden "website" field is a bot: say thanks and do nothing.
      const outcome = trap
        ? "ok"
        : await ctx.runMutation(internal.team.news.requestFromWebsite, {
            email,
            ...(userAgent ? { userAgent } : {}),
          });
      if (isForm && !origin) {
        return outcome === "invalid"
          ? unsubscribePage(
              "That address doesn't look right",
              "Go back and check the email address.",
            )
          : outcome === "busy"
            ? unsubscribePage("Too many sign-ups right now", "Try again in a few minutes.")
            : unsubscribePage(
                "Check your inbox",
                "We sent you an email. Click the button in it to confirm, and you're on the list.",
              );
      }
      const status = outcome === "ok" ? 200 : outcome === "invalid" ? 400 : 429;
      return new Response(JSON.stringify({ outcome }), {
        status,
        headers: { "Content-Type": "application/json", ...newsCors(origin) },
      });
    }),
  });

  // The website's "Join the beta" form, server to server (lib/betaSignUp.ts, convex/team/beta.ts).
  http.route({
    path: "/beta/apply",
    method: "POST",
    handler: httpAction(async (ctx, request) => {
      const json = (status: number, body: Record<string, unknown>) =>
        new Response(JSON.stringify(body), {
          status,
          headers: { "Content-Type": "application/json" },
        });
      if (!hasBetaSecret(request.headers.get("authorization"))) {
        return json(401, { outcome: "unauthorized" });
      }
      let body: unknown = null;
      try {
        body = await request.json();
      } catch {
        body = null;
      }
      const signUp = readBetaSignUp(body);
      if (!signUp) return json(400, { outcome: "invalid" });
      const outcome = await ctx.runMutation(internal.team.beta.apply, signUp);
      return json(outcome === "ok" ? 200 : outcome === "invalid" ? 400 : 429, { outcome });
    }),
  });

  // toSend tells us when an email bounces or is marked as spam (https://tosend.com/docs/guide/webhooks/).
  // Signed with TOSEND_WEBHOOK_SECRET: X-ToSend-Signature is sha256=<hex HMAC of the body>.
  http.route({
    path: "/email/events",
    method: "POST",
    handler: httpAction(async (ctx, request) => {
      const secret = process.env.TOSEND_WEBHOOK_SECRET?.trim();
      if (!secret) return new Response("Not set up", { status: 404 });
      const body = await request.text();
      const expected = `sha256=${await hmacHex(secret, body)}`;
      const given = (request.headers.get("x-tosend-signature") ?? "").trim().toLowerCase();
      if (!sameSecret(given, expected)) {
        return new Response("Bad signature", { status: 401 });
      }
      let event: {
        type?: unknown;
        test?: unknown;
        data?: Record<string, unknown>;
      };
      try {
        event = JSON.parse(body);
      } catch {
        return new Response("Not JSON", { status: 400 });
      }
      const data = event.data ?? {};
      const email = typeof data.email === "string" ? data.email : "";
      if (
        event.test === true ||
        !email ||
        (event.type !== "bounced" && event.type !== "complaint")
      ) {
        return new Response("OK", { status: 200 });
      }
      const when = Date.parse(typeof data.timestamp === "string" ? data.timestamp : "");
      await ctx.runMutation(internal.team.email.recordProblem, {
        email,
        kind: event.type,
        permanent: event.type === "complaint" || data.is_hard_bounce === true,
        reason: typeof data.reason === "string" ? data.reason : String(event.type),
        at: Number.isFinite(when) ? when : Date.now(),
      });
      return new Response("OK", { status: 200 });
    }),
  });
}
