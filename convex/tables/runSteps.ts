import { defineTable } from "convex/server";
import { v } from "convex/values";

export const runStepsTables = {
  // The live state of one step within one run.
  runSteps: defineTable({
    runId: v.id("runs"),
    organizationId: v.string(),
    nodeId: v.string(),
    status: v.union(
      v.literal("pending"),
      v.literal("running"),
      v.literal("waiting_approval"),
      v.literal("done"),
      v.literal("failed"),
      v.literal("skipped"),
    ),
    // One job per incoming file for a one-file step; one job otherwise.
    jobIds: v.array(v.id("jobs")),
    // The file URLs this step hands to the next ones.
    outputs: v.array(v.string()),
    // Variant codes for its files, such as "h02_c01_15s_9x16", which name them.
    labels: v.optional(v.array(v.object({ url: v.string(), label: v.string() }))),
    // Where each of its files came from, written once the step is finished: the file it
    // was made from, the file the run started with, what kind of file it is, and its
    // variant code. See convex/lib/items.ts.
    items: v.optional(
      v.array(
        v.object({
          url: v.string(),
          from: v.union(v.null(), v.string()),
          source: v.union(v.null(), v.string()),
          kind: v.union(
            v.literal("video"),
            v.literal("audio"),
            v.literal("image"),
            v.literal("captions"),
            v.literal("text"),
            v.literal("other"),
          ),
          label: v.optional(v.string()),
        }),
      ),
    ),
    error: v.union(v.null(), v.string()),
    // For a "clips" step, which works in two stages: first it reads each video's length
    // and pauses ("probe"), then it cuts the clips ("cut"). jobIds holds the current
    // stage's jobs.
    // An "if" step reading its files' details is at "check"; a "wait" step is at "wait".
    // A "moments" or "chapters" step first transcribes each video with word timestamps
    // ("listen"), then waits for the model to pick ("pick"); a "moments" step then cuts
    // its moments ("cut").
    // A caption step reading its videos' sizes, to pick the style for each shape, is at "size".
    // An Add B-Roll step listens too, then finds footage ("match"), has the picture model
    // look at the words and the stock found ("look"), and lays the cutaways over ("lay").
    // A "motion" or "sound-effects" step transcribes each video ("listen"), reads its words
    // and places what goes on it ("place"), then draws on it ("render"). A "cleanup" step
    // does the same, also hearing each video's pauses, and "render" cuts the cleaned files.
    // A step keeping a paid-ad disclosure in every cut first transcribes its videos ("hear").
    // "Caption video" with a caption language hears its videos too, then has the words
    // translated and timed and the caption files written ("translate"), then burns them in
    // ("render"). Translate Subtitles hears and translates the same way, then is done.
    // A "clips" step whose clips go straight to Caption video writes each clip's caption
    // file first ("words"), then cuts the clips with the captions burned in ("cut").
    stage: v.optional(
      v.union(
        v.literal("probe"),
        v.literal("words"),
        v.literal("cut"),
        v.literal("check"),
        v.literal("wait"),
        v.literal("listen"),
        v.literal("pick"),
        v.literal("size"),
        v.literal("match"),
        v.literal("look"),
        v.literal("lay"),
        v.literal("place"),
        v.literal("render"),
        // A "footage-check" step waiting for the toolkit to measure each file.
        v.literal("footage"),
        // A "send" step posting its files to an address.
        v.literal("send"),
        v.literal("hear"),
        v.literal("translate"),
        // A Carousel From A Video step taking a picture from each video for its slides.
        v.literal("frames"),
        // A "cleanup" step checking each cleaned file's lip sync against the recording.
        v.literal("sync"),
        // An Agent step waiting for the team's agent to answer.
        v.literal("think"),
        // An Agent step whose agent called a tool the dashboard carries out, waiting for
        // it (agentPause). Paused on purpose: stuck.ts leaves it alone.
        v.literal("paused"),
        // An Agent step working once per file, waiting for its file steps (lib/agentFiles.ts).
        v.literal("files"),
      ),
    ),
    // One file of an Agent step that works once per file (lib/agentFiles.ts): the Agent
    // step it belongs to, that step's node, and its file.
    parentStepId: v.optional(v.id("runSteps")),
    forNode: v.optional(v.string()),
    agentFile: v.optional(v.string()),
    // An Agent step's paused agent run: the run and tool call on the agent server, the tool
    // and what the agent gave it, and once the work is done, its result (pickedUpAt).
    agentPause: v.optional(
      v.object({
        runId: v.string(),
        toolCallId: v.string(),
        tool: v.string(),
        input: v.any(),
        since: v.number(),
        result: v.optional(v.any()),
        pickedUpAt: v.optional(v.number()),
      }),
    ),
    // What an Agent step did, oldest first (the newest 60 kept): each time it asked the
    // agent, and each tool it used. Shown on the run page.
    agentLog: v.optional(
      v.array(
        v.union(
          v.object({
            kind: v.literal("asked"),
            at: v.number(),
            ms: v.number(),
            // What came back: the answer, a tool it wants to use, or no answer.
            outcome: v.union(v.literal("answered"), v.literal("paused"), v.literal("failed")),
            rounds: v.optional(v.number()),
            model: v.optional(v.string()),
            spent: v.number(),
            error: v.optional(v.string()),
          }),
          v.object({
            kind: v.literal("tool"),
            tool: v.string(),
            at: v.number(),
            ms: v.number(),
            // "done": it ran; "test": a test skipped sending; "failed": it failed, was
            // refused or a person said no (error says which).
            outcome: v.union(v.literal("done"), v.literal("test"), v.literal("failed")),
            decided: v.optional(v.union(v.literal("approved"), v.literal("declined"))),
            jobIds: v.array(v.id("jobs")),
            error: v.optional(v.string()),
          }),
        ),
      ),
    ),
    // What an Agent step ran with: the team agent's published version, the automation's
    // live version when the run started, and the model. Set on its first call.
    agentRan: v.optional(
      v.object({
        teamVersion: v.union(v.null(), v.number()),
        automationVersion: v.union(v.null(), v.number()),
        model: v.optional(v.string()),
      }),
    ),
    // The agent server's trace of this step, one across its pauses, to find it in the logs.
    agentTraceId: v.optional(v.string()),
    // How a person (or the time limit) last decided a tool the agent asked to use; kept
    // after the pause ends, so chat messages about it can say how it went.
    toolDecided: v.optional(v.union(v.literal("approved"), v.literal("declined"))),
    // An Agent step's tool calls so far in this run, by tool name, for its most uses.
    toolUses: v.optional(v.record(v.string(), v.number())),
    // In a test of an Agent step: the tool calls that would have sent files out of takewon,
    // which a test does not run, with what the agent gave each.
    wouldSend: v.optional(v.array(v.object({ tool: v.string(), input: v.any() }))),
    // An Agent step's answer, in the shape its settings ask for. Later steps read it as
    // steps.<id>.result, and the answer about their own file as steps.<id>.answer.
    answer: v.optional(v.any()),
    // For "Caption video" with a caption language, or Translate Subtitles: its videos have
    // been heard ("hear").
    heardWords: v.optional(v.boolean()),
    // For "Caption video" with a caption language: each video, the language, and the look
    // and size its caption file is drawn with, in the order of the step's jobs.
    captionPlan: v.optional(
      v.array(
        v.object({
          video: v.string(),
          language: v.string(),
          look: v.record(v.string(), v.union(v.string(), v.number(), v.boolean())),
          width: v.number(),
          height: v.number(),
        }),
      ),
    ),
    // For a Translate Subtitles step: each video's subtitle file in each language, in the
    // team's folder (`key`, under Subtitles/) and the link it is opened by. A file not
    // written yet has no key or link.
    subtitles: v.optional(
      v.array(
        v.object({
          source: v.string(),
          language: v.string(),
          name: v.string(),
          key: v.optional(v.string()),
          link: v.optional(v.string()),
        }),
      ),
    ),
    // For a finished "if" step: the files that left by each way out. `outputs` holds all
    // of them; a later step is handed only those of the way that leads to it.
    branches: v.optional(v.record(v.string(), v.array(v.string()))),
    // For a "wait" step: when it lets the run carry on.
    resumeAt: v.optional(v.number()),
    // For a "Run an automation" step: the run it started.
    childRunId: v.optional(v.id("runs")),
    // Later steps whose work this step did in its own jobs (a Clips step that followed the
    // speaker in each clip), by node id. Those steps hand its files on without working.
    doneFor: v.optional(v.array(v.string())),
    // The planned clips, in the same order as the cut jobs.
    plan: v.optional(
      v.array(
        v.object({
          source: v.string(),
          part: v.number(),
          parts: v.number(),
          start: v.number(),
          seconds: v.number(),
        }),
      ),
    ),
    // What is known about each video a "clips" step cut, kept so its cuts can be opened
    // in a video editor later.
    sources: v.optional(
      v.array(
        v.object({
          url: v.string(),
          fps: v.number(),
          width: v.number(),
          height: v.number(),
          duration: v.number(),
          hasAudio: v.boolean(),
          audioChannels: v.optional(v.number()),
          audioSampleRate: v.optional(v.number()),
        }),
      ),
    ),
    // For a "moments" step: the moments it picked, best first, in the order of the cut
    // jobs and `plan`. Each one's edges are snapped to the transcript's words.
    moments: v.optional(
      v.array(
        v.object({
          source: v.string(),
          start: v.number(),
          end: v.number(),
          title: v.string(),
          why: v.string(),
          // Its virality score, 0 to 99, and the four ratings it is made of, each 1 to 10
          // (viralityScore in automation-core). Missing on moments picked before scores.
          score: v.optional(v.number()),
          scoreParts: v.optional(
            v.object({ hook: v.number(), flow: v.number(), value: v.number(), fit: v.number() }),
          ),
          text: v.string(),
        }),
      ),
    ),
    // For a "chapters" step: the chapters of each video, in order.
    chapters: v.optional(
      v.array(
        v.object({
          source: v.string(),
          start: v.number(),
          title: v.string(),
          bullets: v.array(v.string()),
        }),
      ),
    ),
    // For a "motion" or "sound-effects" step: what it put on each video and when, so a
    // later step (such as B-roll) can keep clear of it.
    placed: v.optional(
      v.array(
        v.object({
          source: v.string(),
          items: v.array(v.object({ start: v.number(), end: v.number(), kind: v.string() })),
        }),
      ),
    ),
    // For a "cleanup" step: what it took out of each video, and the file code of each file
    // it made for it, in the order of its jobs ("hook01", "body", or null).
    // For a "footage-check" step: each file it checked and what is wrong with it, whether
    // it stopped the run, and the note it left in the creator's folder.
    footage: v.optional(
      v.object({
        files: v.array(
          v.object({
            url: v.string(),
            name: v.string(),
            role: v.union(
              v.literal("file"),
              v.literal("body"),
              v.literal("hook"),
              v.literal("ending"),
            ),
            problems: v.array(v.object({ kind: v.string(), says: v.string() })),
            width: v.optional(v.number()),
            height: v.optional(v.number()),
            duration: v.optional(v.number()),
            loudness: v.optional(v.number()),
          }),
        ),
        stopped: v.boolean(),
        creator: v.optional(v.string()),
        note: v.optional(v.string()),
      }),
    ),
    cleaned: v.optional(
      v.array(
        v.object({
          source: v.string(),
          before: v.number(),
          after: v.number(),
          pauses: v.number(),
          pauseSeconds: v.number(),
          retakes: v.number(),
          retakeSeconds: v.number(),
          hooks: v.number(),
          labels: v.array(v.union(v.string(), v.null())),
          // Who filmed it: from the step, or the creator's folder the file was dropped in.
          creator: v.optional(v.string()),
          // Frames each join's sound led its picture by (J-cuts), when on.
          jcut: v.optional(v.number()),
          // The lip-sync check of each file made, in the order of `labels`; null when it
          // could not be run (an older toolkit).
          sync: v.optional(
            v.array(
              v.union(
                v.null(),
                v.object({
                  inSync: v.union(v.boolean(), v.null()),
                  checked: v.number(),
                  off: v.array(v.object({ at: v.number(), lateMs: v.number() })),
                  worstMs: v.union(v.number(), v.null()),
                }),
              ),
            ),
          ),
        }),
      ),
    ),
    // For a "cleanup" step: the lip-sync check each made file is sent once it is cut, in
    // the order of the step's render jobs, and the files and codes kept while it runs.
    syncChecks: v.optional(
      v.array(
        v.object({
          source: v.string(),
          segments: v.array(v.object({ start: v.number(), end: v.number(), output: v.number() })),
          rate: v.number(),
          lead_frames: v.optional(v.number()),
        }),
      ),
    ),
    // For a step keeping a paid creator's ad disclosure in every cut (Length Cuts, Hook And
    // Ending Variants): per video, the disclosure heard and kept, or null when none was.
    disclosures: v.optional(
      v.array(v.object({ source: v.string(), text: v.union(v.string(), v.null()) })),
    ),
    // What a "moments" or "chapters" step left out, said plainly ("2 picks were left out…").
    pickNote: v.optional(v.string()),
    // What a Plan step decided, for the step that carries it out (automation-core plans.ts).
    // For Plan B-Roll: per video, the moments to cover and what to show.
    aiPlan: v.optional(v.any()),
    // While an Add B-Roll step finds footage: the moments and the footage that could cover
    // them, between "match" and "look". Cleared once the cutaways are chosen.
    brollWork: v.optional(v.any()),
    // For a finished Add B-Roll step: the cutaways laid over each video.
    cutaways: v.optional(
      v.array(
        v.object({
          source: v.string(),
          start: v.number(),
          end: v.number(),
          said: v.string(),
          show: v.string(),
          kind: v.union(v.literal("library"), v.literal("stock")),
          ref: v.string(),
          title: v.string(),
          score: v.number(),
          credit: v.optional(v.object({ site: v.string(), page: v.string(), by: v.string() })),
        }),
      ),
    ),
    // Who approved or rejected, for an approval step.
    decidedBy: v.optional(v.string()),
    // For an approval step: the reviewers it named when the run reached it (empty for the
    // whole team), when it decides by itself if nobody has, and whether it did.
    reviewers: v.optional(v.array(v.string())),
    decideBy: v.optional(v.number()),
    decidedAutomatically: v.optional(v.boolean()),
    // For an approval step the client decided from their portal: the name they gave.
    decidedByClient: v.optional(v.string()),
    // How many times this step has tried again after failing.
    retries: v.optional(v.number()),
    // Set while the step waits to try again: when the next try starts, and why the
    // last one failed.
    retryAt: v.optional(v.number()),
    retryError: v.optional(v.string()),
    // Each try that failed and was tried again: when, and why. The newest last.
    tries: v.optional(v.array(v.object({ at: v.number(), error: v.string() }))),
    startedAt: v.union(v.null(), v.number()),
    finishedAt: v.union(v.null(), v.number()),
    // An AI step: what it spent, and what it holds against the run's limit while it waits
    // for an answer, in millionths of a dollar.
    aiSpent: v.optional(v.number()),
    aiHeld: v.optional(v.number()),
  })
    .index("by_run", ["runId"])
    .index("by_organization_and_status", ["organizationId", "status"])
    // Steps that have been going a long time, for the check that ends a stuck one.
    .index("by_status_and_startedAt", ["status", "startedAt"]),
};
