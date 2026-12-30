import { v } from "convex/values";
import { appearanceValidator } from "../lib/appearance";
import { drawingValidator } from "../lib/drawing";
import { reviewPostValidator } from "../lib/reviewPost";
import { tourIdValidator } from "../lib/tours";

export const nodeValidator = v.object({
  id: v.string(),
  kind: v.union(
    v.literal("step"),
    v.literal("approval"),
    v.literal("clips"),
    v.literal("export"),
    v.literal("if"),
    v.literal("wait"),
    // Runs another of the team's automations on its files.
    v.literal("automation"),
    // Picks the best moments of each video and cuts them; groups a video into chapters.
    v.literal("moments"),
    v.literal("chapters"),
    // Lays cutaway footage over each video; has the AI plan where and what first.
    v.literal("broll"),
    v.literal("broll-plan"),
    // Draws motion graphics, or adds sound effects, onto each video.
    v.literal("motion"),
    v.literal("sound-effects"),
    // Has the AI plan which motion graphics go where, for the Add Motion Graphics after it.
    v.literal("motion-plan"),
    // Writes a carousel from what each video says (AI), then draws it in the team's brand.
    v.literal("carousel"),
    // Takes long pauses and retakes out of each recording; can split out its hook takes.
    v.literal("cleanup"),
    // Measures each video before editing and stops or warns when one has a problem.
    v.literal("footage-check"),
    // Writes each video's subtitles in other languages.
    v.literal("subtitles"),
    // Posts the files that reach it, with the run's details, to an address.
    v.literal("send"),
    // Edit In A Style: its edit style is laid onto the steps after it as a run starts.
    v.literal("edit-style"),
    // The team's agent does one job written in its prompt (automation-core agent-step.ts).
    v.literal("agent"),
  ),
  stepId: v.optional(v.string()),
  label: v.optional(v.string()),
  // Turned off: runs hand its files straight on without doing its work.
  off: v.optional(v.boolean()),
  // How it treats files when two or more lines meet at it (automation-core join.ts).
  join: v.optional(
    v.union(v.literal("all"), v.literal("source"), v.literal("position"), v.literal("first")),
  ),
  input: v.record(v.string(), v.any()),
  position: v.object({ x: v.number(), y: v.number() }),
});

export const editorValidator = v.union(
  v.literal("premiere"),
  v.literal("resolve"),
  v.literal("finalcut"),
  v.literal("capcut"),
);

export const edgeValidator = v.object({
  id: v.string(),
  source: v.string(),
  target: v.string(),
  // Which way out of an If the connection leaves by: "yes" or "no".
  branch: v.optional(v.string()),
});

const fileTypeValidator = v.union(
  v.literal("any"),
  v.literal("video"),
  v.literal("audio"),
  v.literal("image"),
);

/** What a slot in a project holds, which decides the files it takes. */
export const deliverableKindValidator = v.union(
  // The full-length video, such as a podcast episode.
  v.literal("video"),
  v.literal("short"),
  v.literal("thumbnail"),
  v.literal("audio"),
  // Anything else the team agreed to deliver.
  v.literal("other"),
);

/** Where a deliverable is, as a column on the project's board. */
export const sceneValidator = v.union(
  v.literal("full"),
  v.literal("panel"),
  v.literal("centre"),
  v.literal("graphic"),
  v.literal("circle"),
);

export const takePartValidator = v.union(
  v.literal("you"),
  v.literal("graphic"),
  v.literal("recording"),
  v.literal("screen"),
);

const stepTargetValidator = v.object({ role: v.string(), name: v.string(), nth: v.number() });

/** One step of a page recording's click path (lib/pageRecording.ts WalkStep). */
export const walkStepValidator = v.union(
  v.object({ do: v.literal("goto"), url: v.string() }),
  v.object({ do: v.literal("click"), target: stepTargetValidator }),
  v.object({ do: v.literal("hover"), target: stepTargetValidator }),
  v.object({
    do: v.literal("type"),
    target: stepTargetValidator,
    text: v.string(),
    clear: v.boolean(),
  }),
  v.object({ do: v.literal("press"), key: v.string() }),
  v.object({ do: v.literal("select"), target: stepTargetValidator, label: v.string() }),
  v.object({
    do: v.literal("scroll"),
    direction: v.union(v.literal("up"), v.literal("down")),
    amount: v.number(),
  }),
  v.object({ do: v.literal("back") }),
  v.object({ do: v.literal("pause"), ms: v.number() }),
);

export const cutValidator = v.object({ what: v.string(), where: v.string() });

export const deliverableStatusValidator = v.union(
  v.literal("todo"),
  v.literal("in_progress"),
  v.literal("review"),
  v.literal("approved"),
  v.literal("published"),
);

export const triggerValidator = v.union(
  v.object({ kind: v.literal("manual") }),
  v.object({ kind: v.literal("webhook") }),
  v.object({
    kind: v.literal("schedule"),
    schedule: v.union(
      v.object({ mode: v.literal("interval"), minutes: v.number() }),
      v.object({ mode: v.literal("daily"), time: v.string(), timeZone: v.string() }),
    ),
  }),
  v.object({
    kind: v.literal("upload"),
    fileType: fileTypeValidator,
    // Length limits in seconds, checked against the details read from the file.
    minSeconds: v.optional(v.number()),
    maxSeconds: v.optional(v.number()),
    // Only files from this place (automation-core upload-rule.ts), and only files whose name
    // holds one of these words, in any case. Left out: any place, any name.
    from: v.optional(
      v.union(
        v.literal("zoom"),
        v.literal("microsoft"),
        v.literal("google_meet"),
        v.literal("google_drive"),
        v.literal("dropbox"),
        v.literal("onedrive"),
        v.literal("here"),
      ),
    ),
    nameHas: v.optional(v.array(v.string())),
    // True: it does not run by itself; each upload it fits shows it, ready to run with one
    // press. Left out: it runs on every upload it fits.
    ask: v.optional(v.boolean()),
  }),
  // A folder in the team's own bucket, checked every minute for new files.
  // With layout "creators", one folder per creator holds hooks/, body/ and endings/, and
  // each creator's takes start one run together.
  v.object({
    kind: v.literal("folder"),
    prefix: v.string(),
    fileType: fileTypeValidator,
    layout: v.optional(v.literal("creators")),
  }),
  // A run of another of the team's automations ended. `automationId` is "" until picked.
  v.object({
    kind: v.literal("finished"),
    automationId: v.string(),
    when: v.union(v.literal("done"), v.literal("failed"), v.literal("either")),
  }),
  v.object({
    kind: v.literal("slot"),
    status: deliverableStatusValidator,
    slotKind: v.union(v.literal("any"), deliverableKindValidator),
  }),
);

/** Triggers after the first one, each with the steps it starts. See automation-core triggers.ts. */
export const moreTriggersValidator = v.array(
  v.object({ id: v.string(), trigger: triggerValidator, starts: v.array(v.string()) }),
);

/**
 * One change to an automation, as the canvas and the agent send it. The shapes are the
 * `Operation` type in packages/automation-core/src/operations/draft.ts.
 */
export const operationValidator = v.union(
  v.object({
    op: v.literal("add"),
    type: v.string(),
    id: v.optional(v.string()),
    after: v.optional(v.string()),
    before: v.optional(v.string()),
    branch: v.optional(v.string()),
    settings: v.optional(v.record(v.string(), v.any())),
    label: v.optional(v.string()),
    join: v.optional(v.array(v.string())),
  }),
  v.object({ op: v.literal("remove"), ids: v.array(v.string()) }),
  v.object({
    op: v.literal("connect"),
    source: v.string(),
    target: v.string(),
    branch: v.optional(v.string()),
  }),
  v.object({ op: v.literal("disconnect"), source: v.string(), target: v.string() }),
  v.object({ op: v.literal("set"), id: v.string(), settings: v.record(v.string(), v.any()) }),
  v.object({ op: v.literal("use"), id: v.string(), field: v.string(), from: v.string() }),
  v.object({ op: v.literal("rename"), id: v.string(), label: v.string() }),
  v.object({
    op: v.literal("meet"),
    id: v.string(),
    mode: v.union(v.literal("all"), v.literal("source"), v.literal("position"), v.literal("first")),
  }),
  v.object({ op: v.literal("switch"), id: v.string(), on: v.boolean() }),
  v.object({ op: v.literal("duplicate"), ids: v.array(v.string()) }),
  v.object({ op: v.literal("trigger"), trigger: triggerValidator, id: v.optional(v.string()) }),
  v.object({
    op: v.literal("addTrigger"),
    trigger: triggerValidator,
    starts: v.optional(v.array(v.string())),
  }),
  v.object({ op: v.literal("removeTrigger"), id: v.string() }),
  v.object({ op: v.literal("name"), name: v.string() }),
  v.object({ op: v.literal("tidy") }),
);

/** One track in the team's music library: a name people pick it by, and where the file is. */
export const musicValidator = v.array(v.object({ name: v.string(), file: v.string() }));

/** What the toolkit read from a file. Mirrors FileDetails in automation-core. */
export const fileDetailsValidator = v.object({
  duration: v.optional(v.number()),
  filesize: v.optional(v.number()),
  format: v.optional(v.string()),
  bitrate: v.optional(v.number()),
  hasVideo: v.optional(v.boolean()),
  hasAudio: v.optional(v.boolean()),
  width: v.optional(v.number()),
  height: v.optional(v.number()),
  fps: v.optional(v.number()),
  videoCodec: v.optional(v.string()),
  audioCodec: v.optional(v.string()),
  audioChannels: v.optional(v.number()),
  audioSampleRate: v.optional(v.number()),
});

export const libraryKindValidator = v.union(
  v.literal("video"),
  v.literal("audio"),
  v.literal("image"),
  v.literal("other"),
);

const skillFindingValidator = v.object({
  severity: v.union(v.literal("ok"), v.literal("warning"), v.literal("block")),
  title: v.string(),
  detail: v.string(),
});

/** What the skill check said (automation-core skill-check.ts). */
export const skillCheckValidator = v.object({
  level: v.union(v.literal("passed"), v.literal("warnings"), v.literal("blocked")),
  score: v.number(),
  findings: v.array(skillFindingValidator),
  checkers: v.array(v.string()),
  registry: v.optional(v.union(v.literal("passed"), v.literal("failed"))),
  fingerprint: v.string(),
  at: v.number(),
});

export const teamSkillValidator = v.object({
  name: v.string(),
  description: v.string(),
  instructions: v.string(),
  // Pages the skill brings along, read by the agent only when the skill needs them.
  references: v.optional(v.array(v.object({ path: v.string(), content: v.string() }))),
  // A library skill's licence, so its author is credited.
  license: v.optional(v.string()),
  // Someone can call it by name in a chat.
  invocable: v.optional(v.boolean()),
  source: v.optional(
    v.object({
      kind: v.union(v.literal("chat"), v.literal("library"), v.literal("written")),
      byName: v.string(),
      at: v.number(),
      repo: v.optional(v.string()),
      skillId: v.optional(v.string()),
    }),
  ),
  check: v.optional(skillCheckValidator),
  // An owner or admin accepted the check's warnings.
  accepted: v.optional(v.object({ byName: v.string(), at: v.number() })),
});

/** What the agent gets from a skill on a turn: no source or check. */
export const agentSkillValidator = v.object({
  name: v.string(),
  description: v.string(),
  instructions: v.string(),
  references: v.array(v.object({ path: v.string(), content: v.string() })),
  invocable: v.boolean(),
});

export const toolSettingValidator = v.union(v.literal("allow"), v.literal("ask"), v.literal("off"));

export const teamAgentContentValidator = v.object({
  instructions: v.string(),
  skills: v.array(teamSkillValidator),
});

export const agentSettingsValidator = v.object({
  model: v.union(v.string(), v.null()),
  houseRules: v.string(),
  platforms: v.array(v.string()),
});

/**
 * A brand kit: what a team, one of its clients or one person on it looks and sounds like
 * (convex/lib/brandKits.ts). Every part can be left out; a client's or a person's kit fills
 * in on top of its team's.
 */
export const brandKitValidator = v.object({
  logos: v.optional(
    v.object({
      full: v.optional(v.string()),
      mark: v.optional(v.string()),
      light: v.optional(v.string()),
      dark: v.optional(v.string()),
      watermark: v.optional(v.string()),
    }),
  ),
  colors: v.optional(
    v.object({
      primary: v.optional(v.string()),
      accent: v.optional(v.string()),
      background: v.optional(v.string()),
      text: v.optional(v.string()),
      extra: v.optional(v.array(v.string())),
    }),
  ),
  fonts: v.optional(
    v.object({
      heading: v.optional(v.string()),
      body: v.optional(v.string()),
      captions: v.optional(v.string()),
    }),
  ),
  card: v.optional(v.string()),
  intro: v.optional(v.string()),
  outro: v.optional(v.string()),
  music: v.optional(musicValidator),
  // Picks from the library, by entry id: a caption kit (a look for each shape) and a
  // titles kit (lower third, title and chapter designs). See lib/kitPicks.ts.
  kits: v.optional(
    v.object({
      captions: v.optional(v.string()),
      titles: v.optional(v.string()),
    }),
  ),
  // Words to spell right: names and terms the team's videos use, such as a product or a
  // guest's name. Every transcript and fresh caption is made with them (lib/spelling.ts).
  spelling: v.optional(v.array(v.string())),
  // A person's own kit only: who they are on camera, for lower thirds.
  person: v.optional(
    v.object({
      name: v.optional(v.string()),
      title: v.optional(v.string()),
      headshot: v.optional(v.string()),
    }),
  ),
});

export const captionLookValidator = v.object({
  style: v.optional(
    v.union(
      v.literal("highlight"),
      v.literal("karaoke"),
      v.literal("word_by_word"),
      v.literal("underline"),
      v.literal("classic"),
    ),
  ),
  font_family: v.optional(v.string()),
  font_size: v.optional(v.number()),
  bold: v.optional(v.boolean()),
  all_caps: v.optional(v.boolean()),
  max_words_per_line: v.optional(v.number()),
  line_color: v.optional(v.string()),
  word_color: v.optional(v.string()),
  outline_color: v.optional(v.string()),
  outline_width: v.optional(v.number()),
  shadow_offset: v.optional(v.number()),
  position: v.optional(
    v.union(v.literal("top_center"), v.literal("middle_center"), v.literal("bottom_center")),
  ),
  box: v.optional(v.boolean()),
  box_color: v.optional(v.string()),
  box_padding: v.optional(v.number()),
  pop: v.optional(v.boolean()),
});

/** A team's captions: misheard words and how to write them, saved looks, a look per shape. */
export const captionSetupValidator = v.object({
  fixes: v.array(v.object({ find: v.string(), replace: v.string() })),
  styles: v.array(v.object({ name: v.string(), look: captionLookValidator })),
  byShape: v.object({
    vertical: v.optional(v.string()),
    wide: v.optional(v.string()),
    square: v.optional(v.string()),
  }),
  // The language spoken in the team's videos, or "auto" (automation-core spoken-language.ts).
  language: v.optional(v.string()),
});

/** A team's Motion settings: the preset picked, its style as changed, and the names shown. */
export const motionSetupValidator = v.object({
  preset: v.string(),
  style: v.object({
    look: v.string(),
    busy: v.string(),
    pieces: v.array(v.string()),
    opening: v.string(),
    ending: v.string(),
    sound: v.string(),
    showsUnsaid: v.boolean(),
    // How lower thirds, titles and chapters are laid out, from a titles kit.
    designs: v.optional(
      v.object({
        lower_third: v.optional(v.string()),
        title: v.optional(v.string()),
        chapter: v.optional(v.string()),
        follow: v.optional(v.string()),
        quote: v.optional(v.string()),
        logo: v.optional(v.string()),
      }),
    ),
    // A sound kit's swaps: one of the nine usual sounds -> the toolkit sound played instead.
    soundSet: v.optional(v.record(v.string(), v.string())),
  }),
  hostName: v.string(),
  hostRole: v.string(),
  handle: v.string(),
  callToAction: v.string(),
  notes: v.string(),
});

// Users, sessions, organizations (teams), members and invitations live in the
// Better Auth component (convex/betterAuth). App tables point at a team by its
// organization id, and every read or write checks membership first (lib/authz.ts).
// For one kind of news: whether it shows under the bell, is emailed, and goes to each
// chat app the member linked. Left out: the kind's default.
// Where someone asked for, or stopped, product news.
export const newsSource = v.union(
  v.literal("signup"),
  v.literal("website"),
  v.literal("settings"),
  v.literal("unsubscribe_link"),
  v.literal("complaint"),
  v.literal("operator"),
);

// Who a broadcast goes to: people who asked for product news, or account holders, for
// notices about their account or the service (never marketing).
export const broadcastAudience = v.union(
  v.literal("news"),
  v.literal("accounts"),
  v.literal("trial_teams"),
  v.literal("paid_teams"),
);

export const kindChannels = v.object({
  bell: v.optional(v.boolean()),
  email: v.optional(v.boolean()),
  telegram: v.optional(v.boolean()),
  slack: v.optional(v.boolean()),
  discord: v.optional(v.boolean()),
  teams: v.optional(v.boolean()),
});

export const chatAppValidator = v.union(
  v.literal("telegram"),
  v.literal("slack"),
  v.literal("discord"),
  v.literal("teams"),
);

/**
 * Set on an uploaded or library file left on a storage the team used before it switched
 * servers (convex/library/leftBehind.ts): which storage, so a file on the hosted storage can still
 * be read from there, and one on another earlier storage is shown as out of reach.
 */
export const storedOnValidator = v.object({
  // The storage of the server the operator lends (HOSTED_TOOLKIT_URL).
  hosted: v.boolean(),
  bucket: v.string(),
  endpoint: v.union(v.null(), v.string()),
});

/**
 * One piece of a transcript: what was said between start and end (seconds), and each word
 * with when it is said (text, start, end), for subtitles. Words are missing on a transcript
 * made before words were kept, and on a caption file.
 */
export const transcriptPieceFields = {
  start: v.number(),
  end: v.number(),
  text: v.string(),
  words: v.optional(v.array(v.object({ t: v.string(), s: v.number(), e: v.number() }))),
};

/** Whether the agent server answered its last check (convex/agent/agentHealth.ts). */
export const agentHealthStatusValidator = v.union(
  v.literal("not_set_up"),
  v.literal("answering"),
  v.literal("checking_again"),
  v.literal("unreachable"),
);

/** Where a calendar post is: planned, approved to go out, or posted (by hand). */
export const calendarPostStatus = v.union(
  v.literal("planned"),
  v.literal("approved"),
  v.literal("posted"),
);
