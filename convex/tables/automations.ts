import { defineTable } from "convex/server";
import { v } from "convex/values";
import {
  edgeValidator,
  moreTriggersValidator,
  nodeValidator,
  triggerValidator,
} from "./validators";

export const automationsTables = {
  automationNotes: defineTable({
    organizationId: v.string(),
    automationId: v.id("automations"),
    text: v.string(),
    x: v.number(),
    y: v.number(),
    width: v.number(),
    height: v.number(),
    createdBy: v.string(),
    updatedAt: v.number(),
  })
    .index("by_automation", ["automationId"])
    .index("by_organization", ["organizationId"]),

  // A folder on the Automations page that a team names itself, like a workflow folder in
  // n8n. Separate from clients: it only groups the list.
  automationFolders: defineTable({
    organizationId: v.string(),
    name: v.string(),
    createdBy: v.string(),
  }).index("by_organization", ["organizationId"]),

  automations: defineTable({
    organizationId: v.string(),
    name: v.string(),
    // Off: only "Run now" starts it. On: its trigger starts it with nobody logged in.
    enabled: v.boolean(),
    trigger: triggerValidator,
    // Any triggers after the first, and which first steps the first one starts (left out:
    // all the rest). Each run does only what its trigger starts.
    moreTriggers: v.optional(moreTriggersValidator),
    triggerStarts: v.optional(v.array(v.string())),
    // True while the live version has more than one trigger, so the minute-by-minute
    // checks can find its other triggers without reading every automation.
    multiTrigger: v.optional(v.boolean()),
    nodes: v.array(nodeValidator),
    edges: v.array(edgeValidator),
    // Secret part of the webhook address that starts this automation.
    hookToken: v.string(),
    // The ready-made automation it was made from, so follow-ons can be suggested for it.
    starterId: v.optional(v.string()),
    // For a schedule trigger: when it next fires (the soonest, with several). Null otherwise.
    nextRunAt: v.union(v.null(), v.number()),
    // With more than one schedule trigger: when each one next fires.
    scheduleTimes: v.optional(v.array(v.object({ triggerId: v.string(), at: v.number() }))),
    // For a watched folder: only files added after this moment start a run, so
    // switching it on never reprocesses what was already there.
    watchFrom: v.optional(v.number()),
    // Changes not yet published. The fields above are the live version, the one triggers
    // run; while the automation is on, edits are kept here until someone publishes them.
    draft: v.optional(
      v.object({
        name: v.string(),
        trigger: triggerValidator,
        moreTriggers: v.optional(moreTriggersValidator),
        triggerStarts: v.optional(v.array(v.string())),
        nodes: v.array(nodeValidator),
        edges: v.array(edgeValidator),
        updatedBy: v.string(),
        updatedAt: v.number(),
        // Set when the draft began as an earlier version brought back; its number.
        restoredFrom: v.optional(v.number()),
      }),
    ),
    createdBy: v.string(),
    updatedAt: v.number(),
    // How many of its runs go at once; the rest wait their turn (lib/runLimit.ts). No
    // limit when unset. Not part of versions.
    runsAtOnce: v.optional(v.number()),
    // The client this automation works for. Its runs use that client's brand over the
    // team's, and keep their finished files in the client's folder. Not part of versions.
    clientId: v.optional(v.id("clients")),
    // "Brand: Me": the person whose own kit its runs use over the team's, when it is not
    // for a client. Not part of versions.
    brandUserId: v.optional(v.string()),
    // The folder it sits in on the Automations page, only for keeping the list tidy.
    // Not part of versions.
    folderId: v.optional(v.id("automationFolders")),
    // Switched on: each finished run's files are also sent to this Dropbox account, into
    // `folder` (or "/Takewon/<automation>"). Not part of versions.
    dropboxSend: v.optional(
      v.object({
        connectionId: v.id("dropboxConnections"),
        folder: v.optional(v.string()),
        by: v.string(),
      }),
    ),
    // Switched on: each finished run's files are also sent to this Google Drive, into a
    // "takewon/<automation>" folder the dashboard made (`folderId` once made). Not part of
    // versions.
    googleDriveSend: v.optional(
      v.object({
        connectionId: v.id("googleDriveConnections"),
        folderId: v.optional(v.string()),
        by: v.string(),
      }),
    ),
    // The same, to a member's OneDrive. Not part of versions.
    oneDriveSend: v.optional(
      v.object({
        connectionId: v.id("oneDriveConnections"),
        folder: v.optional(v.string()),
        by: v.string(),
      }),
    ),
  })
    .index("by_organization", ["organizationId"])
    .index("by_client", ["clientId"])
    .index("by_folder", ["folderId"])
    .index("by_enabled_and_nextRunAt", ["enabled", "nextRunAt"])
    .index("by_enabled_and_trigger_kind", ["enabled", "trigger.kind"])
    .index("by_enabled_and_multiTrigger", ["enabled", "multiTrigger"])
    // One team's switched-on automations with a trigger of a kind, so a trigger that only
    // starts the team's own automations never reads other teams'.
    .index("by_organization_and_enabled_and_trigger_kind", [
      "organizationId",
      "enabled",
      "trigger.kind",
    ])
    .index("by_organization_and_enabled_and_multiTrigger", [
      "organizationId",
      "enabled",
      "multiTrigger",
    ]),

  // Files a watched folder has already started a run for, so each starts only one.
  // Every version an automation has had as its live version, numbered from 1, so an
  // earlier one can be looked at and brought back. The newest 100 are kept.
  automationVersions: defineTable({
    automationId: v.id("automations"),
    organizationId: v.string(),
    number: v.number(),
    name: v.string(),
    trigger: triggerValidator,
    moreTriggers: v.optional(moreTriggersValidator),
    triggerStarts: v.optional(v.array(v.string())),
    nodes: v.array(nodeValidator),
    edges: v.array(edgeValidator),
    // How it became live: made new, saved while off, published from a draft, or imported.
    source: v.union(
      v.literal("created"),
      v.literal("saved"),
      v.literal("published"),
      v.literal("imported"),
    ),
    // When it was an earlier version brought back, that version's number.
    restoredFrom: v.optional(v.number()),
    byId: v.string(),
    byName: v.string(),
    // When later saves were folded into it (see SAVES_GROUPED_FOR in lib/versions.ts).
    updatedAt: v.optional(v.number()),
  })
    .index("by_automation_and_number", ["automationId", "number"])
    .index("by_organization", ["organizationId"]),

  watchedFiles: defineTable({
    automationId: v.id("automations"),
    key: v.string(),
    etag: v.string(),
  }).index("by_automation_and_key", ["automationId", "key"]),

  // One run of an automation. It keeps its own copy of the steps, so editing the
  // automation never changes a run that is already under way.
  runs: defineTable({
    organizationId: v.string(),
    automationId: v.id("automations"),
    automationName: v.string(),
    status: v.union(
      v.literal("running"),
      v.literal("waiting"),
      v.literal("done"),
      v.literal("failed"),
      v.literal("cancelled"),
    ),
    triggerKind: v.union(
      v.literal("manual"),
      v.literal("webhook"),
      v.literal("schedule"),
      v.literal("upload"),
      v.literal("folder"),
      // Another automation's run ended, and this one follows it.
      v.literal("finished"),
      // A "Run an automation" step in another run started it.
      v.literal("automation"),
      // A project slot moved to the status its trigger waits for.
      v.literal("slot"),
    ),
    // Which of the automation's triggers started it, when it has more than one and it was
    // not the first ("__trigger"). Its run only has the steps that trigger starts.
    triggerId: v.optional(v.string()),
    // What the trigger handed over: file_url, the webhook body, the upload's details.
    trigger: v.any(),
    nodes: v.array(nodeValidator),
    edges: v.array(edgeValidator),
    error: v.union(v.null(), v.string()),
    // The person who pressed "Run now"; null when a trigger started it.
    startedBy: v.union(v.null(), v.string()),
    finishedAt: v.union(v.null(), v.number()),
    // The edit styles its Edit In A Style steps laid on, each with the version used.
    editStyles: v.optional(
      v.array(
        v.object({
          nodeId: v.string(),
          id: v.string(),
          name: v.string(),
          version: v.number(),
          strength: v.union(v.literal("light"), v.literal("normal"), v.literal("strong")),
        }),
      ),
    ),
    // How many times steps in this run have tried again after failing.
    retries: v.optional(v.number()),
    // How many times someone picked this run up where it stopped after it failed.
    pickedUp: v.optional(v.number()),
    // Set when the run failed but at least one of its branches finished: what that branch
    // made is kept in Files and the run shows as partly done.
    partly: v.optional(v.boolean()),
    // The finished files already copied into the team's folder, so picking a partly done
    // run up and finishing it does not copy them a second time.
    keptLinks: v.optional(v.array(v.string())),
    // Set while its finished files are being copied into the team's folder: when the
    // copy last started, and how many times it was started again because the backend
    // restarted in the middle of it (convex/automations/keepAgain.ts).
    keepPending: v.optional(v.boolean()),
    keepTriedAt: v.optional(v.number()),
    keepTries: v.optional(v.number()),
    // Set when someone tested one step on its own: that step's node id. Nobody is
    // alerted when a test fails, since the person testing is watching it.
    test: v.optional(v.string()),
    // A test from a past run: that run, whose steps before the tested one it reused.
    testFrom: v.optional(v.id("runs")),
    // For a run another run started, by a "Run an automation" step or by following it:
    // that run, and the step when a step started it. When the step waits, this run's end
    // moves that step on.
    parentRunId: v.optional(v.id("runs")),
    parentRunStepId: v.optional(v.id("runSteps")),
    // The automations whose runs led to this one, the first one first, this one last. A
    // run never starts one of them again, nor goes deeper than MAX_CHAIN_DEPTH.
    chain: v.optional(v.array(v.id("automations"))),
    // The workflow the automation was part of when the run started, when its review was on.
    workflowId: v.optional(v.id("workflows")),
    // The client the automation was for when the run started.
    clientId: v.optional(v.id("clients")),
    // The person whose own kit the run uses over the team's ("Brand: Me"). Never set
    // together with a client.
    brandUserId: v.optional(v.string()),
    // The project the run works for, and the slot it started from. Its finished files
    // fill the project's empty slots.
    projectId: v.optional(v.id("projects")),
    deliverableId: v.optional(v.id("deliverables")),
    // What the run's AI steps have spent, and what steps waiting on an answer hold
    // against the team's limit, in millionths of a dollar (convex/lib/aiSpend.ts).
    aiSpent: v.optional(v.number()),
    aiHeld: v.optional(v.number()),
    // For a run its webhook started with a callback_url: where its end is reported.
    callbackUrl: v.optional(v.string()),
    // Waiting for one of the automation's runs under way to end, because it runs only a
    // few at a time (automations.runsAtOnce). Its steps have not started.
    heldForSlot: v.optional(v.boolean()),
    // The upload the run works on: the one that started it, the one it was run on by
    // hand, or the one the run it follows worked on. The file's page lists these runs.
    uploadId: v.optional(v.id("uploads")),
  })
    .index("by_automation", ["automationId"])
    .index("by_upload", ["uploadId"])
    .index("by_automation_and_status", ["automationId", "status"])
    .index("by_parentRun", ["parentRunId"])
    .index("by_organization", ["organizationId"])
    .index("by_organization_and_status", ["organizationId", "status"])
    // Runs as they end, for the MCP server's run.finished events.
    .index("by_organization_and_finishedAt", ["organizationId", "finishedAt"])
    // Runs whose files are still being kept, oldest attempt first (convex/automations/keepAgain.ts).
    .index("by_keepPending_and_keepTriedAt", ["keepPending", "keepTriedAt"]),

  // Webhook calls that sent an Idempotency-Key, so the same call sent again within a day
  // answers with the run it already started instead of starting another.
  hookCalls: defineTable({
    automationId: v.id("automations"),
    key: v.string(),
    runId: v.id("runs"),
    at: v.number(),
  })
    .index("by_automation_and_key", ["automationId", "key"])
    .index("by_at", ["at"]),
};
