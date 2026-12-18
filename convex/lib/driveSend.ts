import { ConvexError } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { isMember, requireMember } from "./authz";

/**
 * The "Send to <drive>" switch on an automation, shared by Dropbox, OneDrive and Google
 * Drive: who may switch it, whose drive the files go to, and picking up a finished run's
 * files to send. Each drive keeps its own way of sending a file.
 */

export type SendDrive = "dropbox" | "oneDrive" | "googleDrive";

/** Each drive's connections, its field on an automation, its sends and its name. */
const DRIVES = {
  dropbox: {
    connections: "dropboxConnections",
    field: "dropboxSend",
    sends: "dropboxSends",
    label: "Dropbox",
  },
  oneDrive: {
    connections: "oneDriveConnections",
    field: "oneDriveSend",
    sends: "oneDriveSends",
    label: "OneDrive",
  },
  googleDrive: {
    connections: "googleDriveConnections",
    field: "googleDriveSend",
    sends: "googleDriveSends",
    label: "Google Drive",
  },
} as const;

type ConnectionTable = (typeof DRIVES)[SendDrive]["connections"];
type SendTable = (typeof DRIVES)[SendDrive]["sends"];
type Connection = Doc<ConnectionTable>;
type SendSetting = NonNullable<Doc<"automations">[(typeof DRIVES)[SendDrive]["field"]]>;

/** The caller's own connection to the drive, on that team. */
async function mineOn(
  ctx: Pick<QueryCtx, "db">,
  drive: SendDrive,
  organizationId: string,
  userId: string,
): Promise<Connection | null> {
  const table: ConnectionTable = DRIVES[drive].connections;
  return await ctx.db
    .query(table)
    .withIndex("by_member", (q) => q.eq("organizationId", organizationId).eq("userId", userId))
    .unique();
}

function accountOf(row: Connection): string {
  return "googleName" in row ? row.googleName : row.name;
}

/**
 * What an automation's "Send to <drive>" switch shows, or null to hide it: hidden until
 * the caller or the member it sends for has connected that drive.
 */
export async function sendSwitch(
  ctx: QueryCtx,
  drive: SendDrive,
  automationId: Id<"automations">,
  folderOf: (picked: string | undefined, automation: Doc<"automations">) => string,
) {
  const automation = await ctx.db.get(automationId);
  if (!automation) return null;
  if (!(await isMember(ctx, automation.organizationId))) return null;
  const { userId } = await requireMember(ctx, automation.organizationId);
  const mine = await mineOn(ctx, drive, automation.organizationId, userId);
  const send: SendSetting | undefined = automation[DRIVES[drive].field];
  const target: Connection | null = send ? await ctx.db.get(send.connectionId) : null;
  if (!mine && !target) return null;
  return {
    on: Boolean(send && target),
    canSwitch: Boolean(mine) || Boolean(target && target.userId === userId),
    account: target ? accountOf(target) : mine ? accountOf(mine) : "",
    mine: target ? target.userId === userId : true,
    folder: folderOf(send && "folder" in send ? send.folder : undefined, automation),
  };
}

/**
 * Switches an automation's finished files going to the caller's own drive on or off, into
 * `folder` when one is given ("" means the drive's default folder).
 */
export async function setSendSwitch(
  ctx: MutationCtx,
  drive: SendDrive,
  args: { automationId: Id<"automations">; on: boolean; folder?: string },
): Promise<void> {
  const { field, label } = DRIVES[drive];
  const automation = await ctx.db.get(args.automationId);
  if (!automation) {
    throw new ConvexError({ code: "not_found", message: "That automation is gone." });
  }
  const { userId } = await requireMember(ctx, automation.organizationId);
  if (!args.on) {
    await ctx.db.patch(automation._id, { [field]: undefined });
    return;
  }
  const mine = await mineOn(ctx, drive, automation.organizationId, userId);
  if (!mine) {
    throw new ConvexError({
      code: "not_connected",
      message: `Connect your ${label} in Settings first.`,
    });
  }
  const folder = args.folder?.trim().replace(/\/+$/, "");
  if (folder !== undefined && folder !== "" && !folder.startsWith("/")) {
    throw new ConvexError({ code: "bad_folder", message: `A ${label} folder starts with /.` });
  }
  await ctx.db.patch(automation._id, {
    [field]: { connectionId: mine._id, by: userId, ...(folder ? { folder } : {}) },
  });
}

type RunToSend<D extends SendDrive> = {
  run: Doc<"runs">;
  automation: Doc<"automations">;
  send: NonNullable<Doc<"automations">[(typeof DRIVES)[D]["field"]]>;
  target: Doc<(typeof DRIVES)[D]["connections"]>;
};

/**
 * A finished run whose files go to the drive: its automation, the send setting and the
 * connection they go to. Null when the run isn't done, the switch is off, the connection
 * is gone or on another team, or the run's files were already picked up.
 */
export async function runToSend<D extends SendDrive>(
  ctx: MutationCtx,
  drive: D,
  args: { runId: Id<"runs">; keys: string[] },
): Promise<RunToSend<D> | null>;
export async function runToSend(
  ctx: MutationCtx,
  drive: SendDrive,
  args: { runId: Id<"runs">; keys: string[] },
): Promise<RunToSend<SendDrive> | null> {
  const run = await ctx.db.get(args.runId);
  if (!run || run.status !== "done" || args.keys.length === 0) return null;
  const automation = await ctx.db.get(run.automationId);
  const send: SendSetting | undefined = automation?.[DRIVES[drive].field];
  if (!automation || !send) return null;
  const target: Connection | null = await ctx.db.get(send.connectionId);
  if (!target || target.organizationId !== run.organizationId) return null;
  // A run's files are sent once, even if they are kept again later.
  const sends: SendTable = DRIVES[drive].sends;
  const before = await ctx.db
    .query(sends)
    .withIndex("by_run", (q) => q.eq("runId", run._id))
    .first();
  if (before) return null;
  return { run, automation, send, target };
}
