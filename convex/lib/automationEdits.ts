import {
  applyOperations,
  type AutomationDraft,
  canonical,
  draftProblems,
  followOnTrigger,
  isFollowOn,
  nodesForPlatform,
  placementsFor,
  withinLength,
  fitsUploadRule,
  OperationError,
  outline,
  STARTERS,
  FIRST_TRIGGER,
  triggerWithId,
} from "@takewon/automation-core";
import { v } from "convex/values";
import type { Doc } from "../_generated/dataModel";
import { type MutationCtx } from "../_generated/server";
import { planFor } from "./plan";
import { brandOf } from "./queue";
import { recordVersion } from "./versions";
import { operationValidator } from "../tables/validators";
import { scheduleTimesOf, watchStartOf } from "./triggers";
import {
  type Version,
  checked,
  fail,
  linkProblem,
  liveFields,
  problemOf,
  randomToken,
  storageProblemOf,
  versionOf,
  versionProblem,
  workingCopy,
} from "./automationRules";
import { followedBy } from "./automationRules";

/** The platform the team picked first in setting up, which its clips are made for. */
async function firstPlatform(ctx: MutationCtx, organizationId: string) {
  const settings = await ctx.db
    .query("teamSettings")
    .withIndex("by_organization", (q) => q.eq("organizationId", organizationId))
    .first();
  return placementsFor(settings?.contentGoals?.apps ?? [])[0];
}

/**
 * Makes a new automation, switched off: empty, or from a ready-made one, whose clips are
 * made for the platform the team picked first in setting up.
 */
export async function createAutomation(
  ctx: MutationCtx,
  organizationId: string,
  userId: string,
  givenName: string,
  starterId?: string,
) {
  const starter = starterId ? STARTERS.find((s) => s.id === starterId) : undefined;
  if (starterId && !starter) fail("not_found", "Unknown starter.");
  const name = (givenName.trim() || starter?.name || "").slice(0, 80);
  if (!name) fail("invalid_input", "Give the automation a name.");
  // A follow-on is wired to the team's newest automation it is made to run after, if any.
  const followed =
    starter && isFollowOn(starter) ? await followedBy(ctx, organizationId, starter.follows!) : null;
  const content = {
    name,
    trigger: starter
      ? followed
        ? followOnTrigger(starter, followed)
        : starter.trigger
      : ({ kind: "manual" } as const),
    nodes: starter ? nodesForPlatform(starter.nodes, await firstPlatform(ctx, organizationId)) : [],
    edges: starter?.edges ?? [],
  };
  const automationId = await ctx.db.insert("automations", {
    organizationId,
    ...content,
    ...(starter ? { starterId: starter.id } : {}),
    enabled: false,
    hookToken: randomToken(),
    nextRunAt: null,
    createdBy: userId,
    updatedAt: Date.now(),
  });
  await recordVersion(ctx, { _id: automationId, organizationId }, content, {
    userId,
    source: "created",
  });
  return automationId;
}

export const savedValidator = v.object({
  enabled: v.boolean(),
  // What stops this version running. Null when it is complete.
  problem: v.union(v.null(), v.string()),
  // True when the changes were kept as a draft and the live version is untouched.
  draft: v.boolean(),
  // What is wrong with the other automations it runs or follows, such as a loop. The
  // canvas cannot see the team's other automations, so it is told on every save.
  links: v.optional(v.union(v.null(), v.string())),
});

/**
 * Keeps an edit: as the draft when the automation is on or already has one, otherwise
 * straight into the live version. A draft that matches the live version is dropped.
 */
export async function storeChanges(
  ctx: MutationCtx,
  automation: Doc<"automations">,
  changed: Version,
  userId: string,
  // Kept as a draft even when the automation is off, for changes someone else publishes.
  asDraft = false,
): Promise<{ enabled: boolean; problem: string | null; draft: boolean }> {
  const version = checked(changed);
  if (!asDraft && !automation.enabled && !automation.draft) {
    const stored = await storeLive(ctx, automation, version, { userId, source: "saved" });
    return { ...stored, draft: false };
  }
  const problem = await problemOf(ctx, automation, version);
  const same = canonical(version) === canonical(versionOf(automation));
  await ctx.db.patch(automation._id, {
    draft: same
      ? undefined
      : {
          ...version,
          updatedBy: userId,
          updatedAt: Date.now(),
          // Still based on the version it was brought back from, after more edits.
          ...(automation.draft?.restoredFrom !== undefined
            ? { restoredFrom: automation.draft.restoredFrom }
            : {}),
        },
  });
  return { enabled: automation.enabled, problem, draft: !same };
}

/**
 * Writes the live version, switching the automation off when it can no longer run, and
 * keeps it as a numbered version so it can be brought back later.
 */
async function storeLive(
  ctx: MutationCtx,
  automation: Doc<"automations">,
  version: Version,
  by: Parameters<typeof recordVersion>[3],
): Promise<{ enabled: boolean; problem: string | null }> {
  const problem = await problemOf(ctx, automation, version);
  const enabled = automation.enabled && problem === null;
  await ctx.db.patch(automation._id, {
    ...liveFields(automation, version, enabled),
    draft: undefined,
    enabled,
    updatedAt: Date.now(),
  });
  await recordVersion(ctx, automation, version, by);
  return { enabled, problem };
}

/** Makes an automation's draft its live version (publish, and MCP's publish_automation). */
export async function publishDraft(
  ctx: MutationCtx,
  automation: Doc<"automations">,
  userId: string,
): Promise<void> {
  if (!automation.draft) return;
  const version = checked(automation.draft);
  if (automation.enabled) {
    const problem = await problemOf(ctx, automation, version);
    if (problem) fail("invalid_input", problem);
  }
  await storeLive(ctx, automation, version, {
    userId,
    source: "published",
    restoredFrom: automation.draft.restoredFrom,
  });
}

type Operation = (typeof operationValidator)["type"];

export async function changeAutomation(
  ctx: MutationCtx,
  automation: Doc<"automations">,
  userId: string,
  operations: Operation[],
  asDraft = false,
) {
  if (operations.length === 0 || operations.length > 100) {
    fail("invalid_input", "Send between 1 and 100 changes at a time.");
  }
  let next: AutomationDraft;
  try {
    next = applyOperations(workingCopy(automation) as AutomationDraft, operations);
  } catch (caught) {
    if (caught instanceof OperationError) fail("invalid_input", caught.message);
    throw caught;
  }
  const { enabled, draft } = await storeChanges(ctx, automation, next, userId, asDraft);
  const brand = await brandOf(
    ctx,
    automation.organizationId,
    automation.clientId,
    automation.brandUserId,
  );
  const links = await linkProblem(ctx, automation, next);
  return {
    outline: outline(next, brand),
    problems: [...draftProblems(next, brand), ...(links ? [{ nodeId: null, message: links }] : [])],
    enabled,
    draft,
  };
}

/**
 * Switches an automation on or off. Switching on refuses, in plain words, while something
 * stops it running. Workflows switch all of theirs this way too.
 */
export async function switchAutomation(
  ctx: MutationCtx,
  automation: Doc<"automations">,
  enabled: boolean,
): Promise<void> {
  if (enabled) {
    const problem =
      versionProblem(
        automation,
        await brandOf(ctx, automation.organizationId, automation.clientId, automation.brandUserId),
        (await planFor(ctx)).features,
      ) ??
      (await storageProblemOf(ctx, automation.organizationId, automation)) ??
      (await linkProblem(ctx, automation, automation));
    if (problem) fail("invalid_input", problem);
  }
  await ctx.db.patch(automation._id, {
    enabled,
    // Switching on starts every schedule afresh.
    ...scheduleTimesOf(null, automation, enabled),
    watchFrom: watchStartOf(automation, automation, enabled),
  });
}

/** The automation with what the canvas shows in place of the live version. */
export function withWorkingCopy(automation: Doc<"automations">): Doc<"automations"> {
  const working = workingCopy(automation);
  return {
    ...automation,
    ...working,
    moreTriggers: working.moreTriggers,
    triggerStarts: working.triggerStarts,
  };
}

/** The trigger id asked for, checked, or the first trigger's. */
export function knownTrigger(version: Version, asked: string | undefined): string {
  if (!asked || asked === FIRST_TRIGGER) return FIRST_TRIGGER;
  if (!triggerWithId(version as AutomationDraft, asked)) {
    fail("invalid_input", "That trigger is no longer on this automation.");
  }
  return asked;
}

/**
 * The file a try run works on: the upload asked for, or else the team's newest upload the
 * automation's trigger would take. Brand files (a logo, music) are never picked.
 */
export function pickUpload(
  uploads: Doc<"uploads">[],
  trigger: Doc<"automations">["trigger"],
  uploadId: string | undefined,
): Doc<"uploads"> | string {
  const ready = uploads.filter((upload) => upload.status === "ready" && !upload.purpose);
  if (uploadId) {
    const asked = ready.find((upload) => upload._id === uploadId);
    return asked ?? "That file is not in your team's uploads.";
  }
  const wants = trigger.kind === "upload" ? trigger : null;
  const fits = ready.filter(
    (upload) =>
      !wants ||
      ((wants.fileType === "any" || upload.contentType.split("/")[0] === wants.fileType) &&
        withinLength(wants, upload.details) &&
        fitsUploadRule(wants, upload)),
  );
  if (fits.length > 0) return fits[0];
  return ready.length === 0
    ? "There are no uploads to try it on. Add a file to the Library first."
    : "None of your uploads is the kind of file this automation starts with.";
}

/**
 * The pieces an automation is built from, for the agent: with no type, one line per kind
 * of trigger and step; with a type, that one in full, including the settings it accepts.
 * Served from here so the agent always sees what this deployment really has.
 */
/**
 * `value` without keys that start with "$", which Convex cannot send. A step's settings
 * are described by a JSON Schema, and those carry "$schema".
 */
export function withoutReservedKeys<T>(value: T): T {
  if (Array.isArray(value)) return value.map(withoutReservedKeys) as T;
  if (value === null || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.entries(value)
      .filter(([key]) => !key.startsWith("$"))
      .map(([key, inner]) => [key, withoutReservedKeys(inner)]),
  ) as T;
}
