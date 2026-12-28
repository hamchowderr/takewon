import { defineTable } from "convex/server";
import { v } from "convex/values";

export const toolkitTables = {
  toolkitConnections: defineTable({
    organizationId: v.string(),
    baseUrl: v.string(),
    // AES-GCM ciphertext of the toolkit API key. The plain key never leaves the server.
    apiKeyCipher: v.string(),
    // Last four characters, so people can tell keys apart without seeing them.
    apiKeyHint: v.string(),
    status: v.union(v.literal("ok"), v.literal("failing")),
    buildNumber: v.union(v.null(), v.string()),
    lastCheckedAt: v.number(),
    lastError: v.union(v.null(), v.string()),
    // The bucket the toolkit keeps files in, as it reported at the last check. Uploads,
    // the Files page, review playback and exports all go through the toolkit to it, so a
    // team never enters storage keys here. Missing until a check has read it.
    storage: v.optional(
      v.object({
        bucket: v.string(),
        // The two addresses the toolkit's output links start with (its S3_ENDPOINT_URL and
        // S3_PUBLIC_URL), so links can be followed when a file is renamed or moved.
        endpoint: v.union(v.null(), v.string()),
        publicUrl: v.union(v.null(), v.string()),
      }),
    ),
    createdBy: v.string(),
  }).index("by_organization", ["organizationId"]),

  // How many workers the operator's toolkit that teams share reported at its last check.
  // It is the total of jobs at once there, unless HOSTED_TOOLKIT_JOBS_AT_ONCE sets one.
  sharedToolkitWorkers: defineTable({
    workers: v.union(v.null(), v.number()),
    checkedAt: v.number(),
    // Set while backing off after trouble: the total allowed for now, below the full one.
    allowed: v.optional(v.number()),
    // When the total was last cut, so one burst of failures cuts it once.
    cutAt: v.optional(v.number()),
  }),

  // One run of one toolkit step, started from the test bench or by an automation run.
  jobs: defineTable({
    organizationId: v.string(),
    connectionId: v.id("toolkitConnections"),
    stepId: v.string(),
    // The step input exactly as validated against the catalog schema.
    input: v.any(),
    status: v.union(
      v.literal("queued"),
      v.literal("running"),
      v.literal("done"),
      v.literal("failed"),
    ),
    // Random per-job value the toolkit must present when it posts the result back.
    webhookToken: v.string(),
    toolkitJobId: v.union(v.null(), v.string()),
    // The toolkit's "response" value: a URL, a list of URLs, or structured data.
    result: v.optional(v.any()),
    // Every file URL found in the result, for the outputs library.
    outputs: v.array(v.string()),
    error: v.union(v.null(), v.string()),
    createdBy: v.string(),
    startedAt: v.union(v.null(), v.number()),
    finishedAt: v.union(v.null(), v.number()),
    // When the job was handed to the toolkit. A queued job without it is waiting for a
    // free slot under the team's limit on jobs at once.
    dispatchedAt: v.optional(v.number()),
    // Set when the job waits for or holds a place in the queue of the operator's toolkit
    // that teams share (lib/queues.ts), rather than the queue of the team's own toolkit.
    sharedToolkit: v.optional(v.boolean()),
    // The job's place in its toolkit queue, from when it is queued until it is released
    // after it ends (lib/queue.ts).
    queueItemId: v.optional(v.string()),
    // Set when an automation run created the job, so its result moves the run on.
    runStepId: v.optional(v.id("runSteps")),
    // True when the failure is one another try cannot fix, such as a setting the
    // toolkit refuses. A step in a run does not try such a job again.
    permanent: v.optional(v.boolean()),
    // Set when the job's run was stopped while the toolkit had the job: the toolkit is
    // asked to cancel it (lib/jobs/stop.ts), so it frees its worker.
    stopOnToolkit: v.optional(v.boolean()),
    // When the dashboard last asked the toolkit about a running job whose result is late.
    lastAskedAt: v.optional(v.number()),
    // Set when the library asked for the job, to make one of its files searchable.
    libraryItemId: v.optional(v.id("libraryItems")),
    // Set when the job brings a Zoom recording into the team's folder.
    zoomImportId: v.optional(v.id("zoomImports")),
    // A sample being studied for its look: its sheet of frames or cuts.
    lookStudyId: v.optional(v.id("lookStudies")),
    // A preview of an effect: the cut of the team's video, or the effect drawn on it.
    stylePreviewId: v.optional(v.id("stylePreviews")),
    // Set when the job brings a Google Meet recording into the team's folder.
    googleMeetImportId: v.optional(v.id("googleMeetImports")),
    microsoftImportId: v.optional(v.id("microsoftImports")),
    // Set when the job brings a file from a watched Dropbox folder into the team's folder.
    dropboxImportId: v.optional(v.id("dropboxImports")),
    // Set when the job brings a file from a watched Google Drive folder into the team's folder.
    googleDriveImportId: v.optional(v.id("googleDriveImports")),
    // Set when the job brings a file from a watched OneDrive folder into the team's folder.
    oneDriveImportId: v.optional(v.id("oneDriveImports")),
    // Set when the job brings a video from a pasted link into the team's folder.
    linkImportId: v.optional(v.id("linkImports")),
    // A carousel drawn outside a run (Edit Slides, the agent, an MCP client): what its files
    // are called in the library and what they were made from, once they are drawn.
    carouselFor: v.optional(
      v.object({
        title: v.string(),
        parentId: v.optional(v.id("libraryItems")),
        clientId: v.optional(v.id("clients")),
      }),
    ),
    // When the daily clean-up looked at the job's in-between files and took away the ones
    // nothing points to (inBetweenFiles.ts). Left out: not looked at yet.
    outputsClearedAt: v.optional(v.number()),
    // Set when the job makes a take of a storyboard's video, or joins its takes.
    storyboardVideoId: v.optional(v.id("storyboardVideos")),
    // Set when the job makes a moving preview of a clip for the "clips ready" trial tip.
    tipPreviewId: v.optional(v.id("tipPreviews")),
    // The step, file and settings the job's result is known by (lib/knownResults.ts), for
    // a step whose result is reused rather than made again, such as Transcribe.
    reuseKey: v.optional(v.string()),
    // Set when the job took an earlier job's result instead of going to the toolkit.
    reusedFrom: v.optional(v.id("jobs")),
  })
    .index("by_organization", ["organizationId"])
    .index("by_organization_and_status", ["organizationId", "status"])
    // The clean-up's list of a team's jobs it has not looked at yet.
    .index("by_organization_and_outputsClearedAt", ["organizationId", "outputsClearedAt"])
    .index("by_status", ["status"])
    // The team's jobs not yet in line in a toolkit queue (queueItemId left out).
    .index("by_organization_status_queueItemId", ["organizationId", "status", "queueItemId"])
    // Jobs handed to be sent, by when: finds a send that broke without reading the queue.
    .index("by_status_and_dispatchedAt", ["status", "dispatchedAt"])
    // Every job a step in a run sent, earlier tries too, for the step's log.
    .index("by_runStep", ["runStepId"])
    // Earlier jobs with the same file and settings, newest last (lib/knownResults.ts).
    .index("by_organization_and_reuseKey", ["organizationId", "reuseKey"])
    // Later jobs that took this job's result, so its files are kept for them.
    .index("by_reusedFrom", ["reusedFrom"]),
};
