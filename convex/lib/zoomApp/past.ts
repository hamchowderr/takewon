import { ConvexError } from "convex/values";
import type { Id } from "../../_generated/dataModel";
import { type ActionCtx } from "../../_generated/server";
import { type ZoomMeeting } from "../zoom";
import { PAST_DAYS, HOSTS_AT_ONCE, apiBase } from "./app";
import { accessTokenFor } from "./tokens";

/** The caller's cloud recordings from the last 30 days, newest first. */
export async function pastMeetings(
  ctx: ActionCtx,
  connectionId: Id<"zoomConnections">,
  wholeAccount: boolean,
): Promise<ZoomMeeting[]> {
  let token: string;
  try {
    token = await accessTokenFor(ctx, connectionId);
  } catch (error) {
    throw new ConvexError({ code: "zoom_sign_in", message: (error as Error).message });
  }
  const to = new Date();
  const from = new Date(to.getTime() - PAST_DAYS * 24 * 60 * 60 * 1000);
  const range = { from: from.toISOString().slice(0, 10), to: to.toISOString().slice(0, 10) };
  // A person's Zoom lists only their own. A whole account is listed host by host: Zoom's
  // one-call account list is only for master accounts and refuses everyone else.
  const hosts = wholeAccount ? await accountHosts(token) : ["me"];
  const meetings: ZoomMeeting[] = [];
  for (let start = 0; start < hosts.length; start += HOSTS_AT_ONCE) {
    const batch = hosts.slice(start, start + HOSTS_AT_ONCE);
    const lists = await Promise.all(
      batch.map((host) =>
        zoomList<{ meetings?: ZoomMeeting[] }>(
          token,
          `users/${encodeURIComponent(host)}/recordings`,
          {
            ...range,
            page_size: "300",
          },
        ),
      ),
    );
    for (const list of lists) meetings.push(...(list.meetings ?? []));
  }
  return meetings.sort((a, b) => Date.parse(b.start_time ?? "") - Date.parse(a.start_time ?? ""));
}

/** Everyone active in the connected Zoom account, by their Zoom user id. */
async function accountHosts(token: string): Promise<string[]> {
  const ids: string[] = [];
  let next = "";
  do {
    const page = await zoomList<{ users?: { id: string }[]; next_page_token?: string }>(
      token,
      "users",
      { status: "active", page_size: "300", ...(next ? { next_page_token: next } : {}) },
    );
    ids.push(...(page.users ?? []).map((one) => one.id));
    next = page.next_page_token ?? "";
  } while (next);
  return ids;
}

/** One GET to Zoom's API; a refusal carries Zoom's own reason, so it can be acted on. */
async function zoomList<T>(token: string, path: string, query: Record<string, string>): Promise<T> {
  const url = new URL(`${apiBase()}/${path}`);
  for (const [key, value] of Object.entries(query)) url.searchParams.set(key, value);
  let response: Response;
  try {
    response = await fetch(url, { headers: { authorization: `Bearer ${token}` } });
  } catch {
    throw new ConvexError({
      code: "unreachable",
      message: "Zoom could not be reached. Try again.",
    });
  }
  if (!response.ok) {
    const reason = await response
      .json()
      .then((body: { message?: unknown }) => (typeof body.message === "string" ? body.message : ""))
      .catch(() => "");
    throw new ConvexError({
      code: "zoom_refused",
      message: `Zoom did not list your recordings (HTTP ${response.status})${reason ? `: ${reason}` : "."}`,
    });
  }
  return (await response.json()) as T;
}

export interface PastRecording {
  meetingUuid: string;
  topic: string;
  startTime: number;
  minutes: number | null;
  size: number;
  brought: boolean;
}

export type Mine = {
  connectionId: Id<"zoomConnections">;
  wholeAccount: boolean;
  brought: string[];
};
