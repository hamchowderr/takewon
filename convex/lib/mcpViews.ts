import { getNodeType } from "@takewon/automation-core";
import { getStep } from "@takewon/step-catalog";
import { ConvexError } from "convex/values";
import type { Doc } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import { NOT_IN_CHATGPT, stepsNotForChatgpt } from "./mcpChatgpt";
import { approvalView } from "./approvals.paid";
import { membersOf, type TeamMembers } from "./members";
import { incomingFiles } from "./stepFiles";

/**
 * The dashboard as an MCP server, at <Convex site>/mcp. An agent signs in with OAuth as a
 * person on one team (claude.ai connectors, Claude Code, Cursor), or sends one of the
 * team's keys (Settings, MCP). It can do what that person can in the dashboard for
 * automations: list them, build and change them (changes wait as a draft until published),
 * publish, switch them on or off, run one on a file, follow the run, and decide approvals.
 *
 * In chat apps that can show forms it asks the person directly where that helps: which
 * file to run on, whether to switch an automation on, and what should change when sending
 * an approval back. In apps that follow tasks (and do not show the run page), a run comes
 * back as a task the app follows to the end, and a review it reaches is asked as a form.
 */

/**
 * A file by its name only. Finished files sit behind links that let whoever holds them
 * download the file, so those links never go to a chat: the person opens the files in
 * takewon, at the run's address, where they are signed in.
 */
export function fileNameOf(address: string): string {
  const path = address.split(/[?#]/)[0];
  const last = path.split("/").filter(Boolean).pop() ?? path;
  try {
    return decodeURIComponent(last);
  } catch {
    return last;
  }
}

export const fileNames = (addresses: string[]) => [...new Set(addresses)].map(fileNameOf);

export const site = () => (process.env.SITE_URL ?? "").replace(/\/+$/, "");

/** An effect's page in the Style Library. */
export const effectLink = (id: string) => `${site()}/effects/view?id=${encodeURIComponent(id)}`;

export const automationLink = (id: string) => `${site()}/automations/${id}`;

export const storyboardLink = (id: string) => `${site()}/projects/${id}?view=storyboard`;

export const runLink = (automation: string, run: string) =>
  `${site()}/automations/${automation}/runs/${run}`;

export function said(message: string): never {
  throw new ConvexError({ code: "mcp", message });
}

export const STARTS: Record<string, string> = {
  manual: "Run by hand",
  webhook: "Its webhook address",
  schedule: "A schedule",
  upload: "A new upload",
  folder: "A file in a watched folder",
  finished: "Another automation ending",
};

/** How an automation starts, in words: "A new upload, or A schedule". */
export function startsWith(automation: Doc<"automations">): string {
  return [automation.trigger, ...(automation.moreTriggers ?? []).map((each) => each.trigger)]
    .map((trigger) => STARTS[trigger.kind] ?? trigger.kind)
    .join(", or ");
}

export function stepName(node: Doc<"runs">["nodes"][number]): string {
  if (node.label) return node.label;
  const named: Record<string, string> = {
    approval: "Approval",
    clips: "Clips for a platform",
    if: "If",
    wait: "Wait",
    export: "Export for editors",
    automation: "Run an automation",
  };
  return named[node.kind] ?? getStep(node.stepId ?? "")?.title ?? node.stepId ?? "Step";
}

export function runLine(run: Doc<"runs">) {
  return {
    run_id: run._id,
    automation_id: run.automationId,
    automation: run.automationName,
    status: run.status,
    started_at: new Date(run._creationTime).toISOString(),
    finished_at: run.finishedAt ? new Date(run.finishedAt).toISOString() : null,
    error: run.error,
    address: runLink(run.automationId, run._id),
  };
}

export async function ownAutomation(ctx: QueryCtx, organizationId: string, automationId: string) {
  const id = ctx.db.normalizeId("automations", automationId);
  const automation = id ? await ctx.db.get(id) : null;
  if (!automation || automation.organizationId !== organizationId) {
    said("There is no automation with that id on this team. list_automations gives the ids.");
  }
  return automation;
}

/**
 * ChatGPT: an automation with steps outside the editing list (lib/mcpChatgpt.ts) is not
 * run, published or switched on from there, so nothing ChatGPT starts sends or uploads.
 */
export function editingStepsOnly(
  name: string,
  nodes: { kind: string; stepId?: string; label?: string }[],
  doing: "run" | "published" | "switched on",
): void {
  const others = stepsNotForChatgpt(nodes, (type) => getNodeType(type)?.title ?? type);
  if (others.length > 0) {
    said(
      `${NOT_IN_CHATGPT} "${name}" also has ${others.join(", ")}, so it can only be ${doing} in takewon.`,
    );
  }
}

/** The file a run starts on: an upload of the team's, a link, or none. */
export async function fileOfRun(
  ctx: QueryCtx,
  organizationId: string,
  uploadId: string | undefined,
  fileUrl: string | undefined,
): Promise<string | null> {
  if (uploadId) {
    const id = ctx.db.normalizeId("uploads", uploadId);
    const upload = id ? await ctx.db.get(id) : null;
    if (!upload || upload.organizationId !== organizationId || upload.status !== "ready") {
      said("There is no upload with that id on this team. list_uploads gives the ids.");
    }
    // Swapped for a signed link to the file when each job is sent (storage.ts).
    return `upload:${upload._id}`;
  }
  if (fileUrl) {
    const link = fileUrl.trim();
    if (!/^https?:\/\//.test(link) || link.length > 2000) {
      said("file_url must be a link starting with https:// or http://.");
    }
    return link;
  }
  return null;
}

/** An approval as an agent sees it: who decides, whether its person may, what to look at. */
export function approvalLine(
  step: Doc<"runSteps">,
  run: Doc<"runs">,
  byNode: Map<string, Doc<"runSteps">>,
  members: TeamMembers,
  userId: string,
) {
  const view = approvalView(step, run, members, userId);
  const node = run.nodes.find((each) => each.id === step.nodeId);
  return {
    approval_id: step._id,
    step: node ? stepName(node) : "Approval",
    waiting_since: new Date(step.startedAt ?? step._creationTime).toISOString(),
    asked: view.asked.length ? view.asked : "anyone on the team",
    you_may_decide: view.mayDecide,
    decide_by: view.decideBy ? new Date(view.decideBy).toISOString() : null,
    when_time_up: view.decideBy ? view.whenTimeUp : null,
    files: node ? fileNames(incomingFiles(node, run, byNode)).slice(0, 50) : [],
  };
}

/** The approval a run is waiting at, if it is waiting at one. */
export async function waitingApproval(
  ctx: QueryCtx,
  run: Doc<"runs">,
  steps: Doc<"runSteps">[],
  userId: string,
) {
  const step = steps.find((each) => each.status === "waiting_approval");
  if (!step) return null;
  const byNode = new Map(steps.map((each) => [each.nodeId, each]));
  return approvalLine(step, run, byNode, await membersOf(ctx, run.organizationId), userId);
}

export const text = (value: unknown) =>
  typeof value === "string" && value.trim() ? value.trim() : undefined;

export const count = (value: unknown, fallback: number, most: number) =>
  typeof value === "number" && Number.isFinite(value)
    ? Math.min(most, Math.max(1, Math.floor(value)))
    : fallback;

/** Who is asking: a person on a team (OAuth), or a team key acting as its maker. */
/** Who is calling: the person, their team, and whether the app is ChatGPT (lib/mcpChatgpt.ts). */
export type Caller = { organizationId: string; userId: string; chatgpt?: boolean };
