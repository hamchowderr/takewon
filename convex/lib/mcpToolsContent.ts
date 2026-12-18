import { CAROUSEL_LAYOUT_IDS, CAROUSEL_LAYOUTS } from "@takewon/step-catalog";
import {
  BLOCK_GUIDE,
  DRAFT_PLACES,
  EDIT_BROLL,
  EDIT_PACES,
  EDIT_SHAPES,
  EDIT_SOUNDS,
  STYLE_KINDS,
} from "@takewon/style-library";
import { icon } from "./mcpIcons";
import { SUPPORT_CATEGORIES, SUPPORT_CATEGORY_IDS } from "./supportCategories";
import type { McpPrompt, McpTool } from "./mcpServer";
import { SCRIPT_FORM, list, projectId, shape, textOrNull } from "./mcpToolsAutomations";
/** The tools for projects, storyboards, carousels, styles and help. */
export const CONTENT_TOOLS: McpTool[] = [
  {
    name: "list_projects",
    title: "List projects",
    description:
      "The team's projects, most recently changed first, with the id the storyboard tools take and whether each has a storyboard.",
    inputSchema: {
      type: "object",
      properties: { limit: { type: "integer", minimum: 1, maximum: 50, default: 20 } },
      additionalProperties: false,
    },
    readOnly: true,
    icons: icon("folder-open"),
    outputSchema: list(
      shape({
        project_id: { type: "string" },
        name: { type: "string" },
        has_storyboard: { type: "boolean" },
        address: { type: "string" },
      }),
    ),
  },
  {
    name: "read_storyboard",
    title: "Read a storyboard",
    description:
      "A project's storyboard: its script as text (the form write_storyboard takes) and each take's number, chapter, line, scene and where it stands (waiting for a take, needs a graphic, ready). Read it before changing one.",
    inputSchema: {
      type: "object",
      properties: { project_id: projectId },
      required: ["project_id"],
      additionalProperties: false,
    },
    readOnly: true,
    icons: icon("file-text"),
    outputSchema: shape({
      project: { type: "string" },
      has_storyboard: { type: "boolean" },
      aspect: textOrNull,
      length: textOrNull,
      script: textOrNull,
      takes: {
        type: "array",
        items: shape({
          number: { type: "integer" },
          chapter: { type: "string" },
          line: { type: "string" },
          scene: { type: "string" },
          status: { type: "string" },
        }),
      },
      address: { type: "string" },
    }),
  },
  {
    name: "write_storyboard",
    title: "Write a storyboard",
    description: `Writes a project's storyboard from a script, starting it when the project has none and otherwise replacing its chapters and takes (lines kept word for word keep their files). Use it to plan a video from a script, or from a transcript you have read. ${SCRIPT_FORM}`,
    inputSchema: {
      type: "object",
      properties: {
        project_id: projectId,
        script: { type: "string", minLength: 1, maxLength: 400000, description: SCRIPT_FORM },
        aspect: {
          type: "string",
          enum: ["16:9", "9:16", "1:1", "4:5"],
          description: "The video's shape. Left out: 16:9 for a new one, else unchanged.",
        },
        source: {
          type: "string",
          maxLength: 200,
          description: 'Where the lines came from, such as "From the script Launch Day".',
        },
      },
      required: ["project_id", "script"],
      additionalProperties: false,
    },
    readOnly: false,
    icons: icon("pencil"),
    outputSchema: shape({
      chapters: { type: "integer" },
      takes: { type: "integer" },
      started: { type: "boolean" },
      address: { type: "string" },
    }),
  },
  {
    name: "storyboard_from_upload",
    title: "Storyboard from an upload",
    description:
      "Adds the lines said in one of the team's uploads to a project's storyboard: a line for every sentence with its own clip, retakes left out, chapters at long pauses. Name the upload by its short ID from the Library, like V12.",
    inputSchema: {
      type: "object",
      properties: {
        project_id: projectId,
        file: { type: "string", description: "The upload's short ID, like V12." },
      },
      required: ["project_id", "file"],
      additionalProperties: false,
    },
    readOnly: false,
    destructive: false,
    icons: icon("upload"),
    outputSchema: shape({
      chapters: { type: "integer" },
      takes: { type: "integer" },
      address: { type: "string" },
    }),
  },
  {
    name: "match_storyboard_takes",
    title: "Match recorded takes",
    description:
      "Puts recorded takes into a project's storyboard by what was said in them: each line is found in the named recordings, and when a line was said more than once the best take is used. Lines with a take keep it unless replace is true.",
    inputSchema: {
      type: "object",
      properties: {
        project_id: projectId,
        files: {
          type: "array",
          items: { type: "string" },
          minItems: 1,
          maxItems: 20,
          description: "The recordings' short IDs, like V12.",
        },
        replace: { type: "boolean", description: "Pick again for lines that already have a take." },
      },
      required: ["project_id", "files"],
      additionalProperties: false,
    },
    readOnly: false,
    icons: icon("list-checks"),
    outputSchema: shape({
      matched: { type: "integer" },
      picked: { type: "array", items: { type: "integer" } },
      missing: { type: "array", items: { type: "integer" } },
      not_ready: { type: "array", items: { type: "string" } },
      address: { type: "string" },
    }),
  },
  {
    name: "make_storyboard_video",
    title: "Make the storyboard's video",
    description:
      "Makes a project's storyboard, or one chapter of it, into one finished video: every take in its scene, joined in order, kept in the Library. Takes still waiting for their file are left out and named. It runs in the background; the Storyboard tab shows how far it is.",
    inputSchema: {
      type: "object",
      properties: {
        project_id: projectId,
        chapter: { type: "string", description: "Only this chapter, by its title." },
      },
      required: ["project_id"],
      additionalProperties: false,
    },
    readOnly: false,
    destructive: false,
    icons: icon("play"),
    outputSchema: shape({
      takes: { type: "integer" },
      skipped: { type: "array", items: { type: "integer" } },
      plain: { type: "array", items: { type: "integer" } },
      address: { type: "string" },
    }),
  },
  {
    name: "make_carousel",
    title: "Draw a carousel",
    description: `Draws an Instagram or LinkedIn carousel from slides written as text, in the team's brand colour, font and logo (or a client's, when it sums up that client's file). It joins the Library as one image per slide, a PDF for LinkedIn and a zip of the slides. It takes about a minute: check_carousel says when it is done. Write the slides yourself: start with a hook that makes people swipe, one idea a slide in few words, 5 to 10 slides, and a CTA last. ${CAROUSEL_LAYOUTS.map((one) => `${one.id}: ${one.description}`).join(" ")}`,
    inputSchema: {
      type: "object",
      properties: {
        slides: {
          type: "string",
          maxLength: 20000,
          description:
            "One slide a block, with a blank line between. The first line is the title; start it with Hook:, Point:, List:, Quote:, Number: or CTA:. Lines starting with '- ' are list points; '— Name' under a quote says who said it; 'Picture: https://…' adds a picture.",
        },
        layout: {
          type: "string",
          enum: [...CAROUSEL_LAYOUT_IDS],
          description: "The look; headline when left out.",
        },
        size: {
          type: "string",
          enum: ["4:5", "1:1"],
          description: "4:5 (Instagram's tall) unless asked for square.",
        },
        title: {
          type: "string",
          maxLength: 150,
          description: "A short name for it in the Library.",
        },
        name: {
          type: "string",
          maxLength: 60,
          description: "The person's name, shown on the slides.",
        },
        handle: { type: "string", maxLength: 60, description: "Their handle, like @anaruiz." },
        from: { type: "string", description: "The short ID of the file it sums up, like V12." },
      },
      required: ["slides"],
      additionalProperties: false,
    },
    readOnly: false,
    destructive: false,
    openWorld: true,
    icons: icon("gallery-horizontal"),
    outputSchema: shape({
      job_id: { type: "string" },
      status: { type: "string", enum: ["drawing", "failed", "done"] },
    }),
  },
  {
    name: "check_carousel",
    title: "Check a carousel",
    description:
      "How a carousel make_carousel started is going: still drawing, failed and why, or done with each file's short ID (the slides in order, then the PDF, then the zip) and its address.",
    inputSchema: {
      type: "object",
      properties: { job_id: { type: "string", description: "As make_carousel gave it." } },
      required: ["job_id"],
      additionalProperties: false,
    },
    readOnly: true,
    icons: icon("gallery-horizontal"),
    outputSchema: shape({
      status: { type: "string", enum: ["drawing", "failed", "done"] },
      error: { type: "string" },
      files: { type: "array", items: { type: "string" } },
      address: { type: "string" },
    }),
  },
  {
    name: "search_styles",
    title: "Find effects and styles",
    description: `Finds effects, styles and kits in the team's Style Library: takewon's own and the ones the team, its clients and the person saved. Best matches first, each with when to use it and its page. Kinds: ${STYLE_KINDS.join(", ")}.`,
    inputSchema: {
      type: "object",
      properties: {
        query: {
          type: "string",
          maxLength: 200,
          description:
            "Words to look for, like 'lower third' or 'calm podcast'. Leave out to list.",
        },
        kind: { type: "string", enum: [...STYLE_KINDS], description: "Only this kind." },
        limit: {
          type: "integer",
          minimum: 1,
          maximum: 20,
          description: "How many, 10 unless asked.",
        },
      },
      additionalProperties: false,
    },
    readOnly: true,
    icons: icon("swatch-book"),
    outputSchema: shape({
      total: { type: "integer" },
      entries: { type: "array", items: { type: "object" } },
    }),
  },
  {
    name: "get_style",
    title: "Read an effect or style",
    description:
      "Reads one effect, style or kit in full by the id search_styles gave: what it does, when to use it and when to leave it out, the words it is filled with, and whether preview_style can draw it.",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string", maxLength: 300, description: "Like builtin:piece/lower_third." },
      },
      required: ["id"],
      additionalProperties: false,
    },
    readOnly: true,
    icons: icon("swatch-book"),
    outputSchema: shape({ id: { type: "string" }, name: { type: "string" } }),
  },
  {
    name: "preview_style",
    title: "Preview an effect",
    description:
      "Draws an effect on 6 seconds of the team's newest video, so the person sees it on footage like theirs. Works for motion graphics, transitions, camera moves and sounds (get_style says can_preview). It takes about a minute: check_style_preview says when it is ready. Everyone on the team sees the preview on the effect's page.",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string", maxLength: 300, description: "The effect's id, from search_styles." },
      },
      required: ["id"],
      additionalProperties: false,
    },
    readOnly: false,
    destructive: false,
    icons: icon("film"),
    outputSchema: shape({ id: { type: "string" }, status: { type: "string" } }),
  },
  {
    name: "check_style_preview",
    title: "Check an effect preview",
    description:
      "The latest preview of an effect: still drawing, failed and why, or ready with the video to watch.",
    inputSchema: {
      type: "object",
      properties: { id: { type: "string", maxLength: 300, description: "The effect's id." } },
      required: ["id"],
      additionalProperties: false,
    },
    readOnly: true,
    icons: icon("film"),
    outputSchema: shape({
      id: { type: "string" },
      status: { type: "string", enum: ["none", "working", "ready", "failed"] },
      on: { type: "string" },
      error: { type: "string" },
      address: { type: "string" },
    }),
  },
  {
    name: "draft_style",
    title: "Draft a new effect",
    description: `Saves an HTML graphic template you write (a title card, lower third, label and so on, with fields the team fills in) to the team's Style Library when nothing in search_styles fits. It draws text, shapes and the team's own logo and pictures over their recordings; it does not create video or pictures. It is saved as a draft: it shows on the Effects page, where preview_style can draw it, and joins the library only once a team owner or admin approves it there (a draft just for the person is theirs to approve). ${BLOCK_GUIDE}`,
    inputSchema: {
      type: "object",
      properties: {
        name: { type: "string", maxLength: 60, description: "In Title Case, our own words." },
        summary: { type: "string", maxLength: 300, description: "What it does." },
        when_to_use: { type: "string", maxLength: 300 },
        when_not_to: { type: "string", maxLength: 300 },
        tags: { type: "array", items: { type: "string" }, maxItems: 10 },
        place: { type: "string", enum: [...DRAFT_PLACES], description: "Where it sits." },
        seconds: { type: "number", minimum: 0.5, maximum: 30, description: "How long it shows." },
        html: { type: "string", maxLength: 200000, description: "The block's HTML." },
        fields: {
          type: "array",
          maxItems: 40,
          description: "Each {{field}} the HTML fills in.",
          items: {
            type: "object",
            properties: {
              name: { type: "string" },
              kind: {
                type: "string",
                enum: ["text", "number", "color", "font", "image", "items", "logo"],
              },
              label: { type: "string" },
              default: {},
              optional: { type: "boolean" },
            },
            required: ["name"],
          },
        },
        for: {
          type: "string",
          enum: ["team", "me"],
          description: "team unless it is only for the person.",
        },
      },
      required: ["name", "summary", "when_to_use", "html", "fields"],
      additionalProperties: false,
    },
    readOnly: false,
    destructive: false,
    icons: icon("swatch-book"),
    outputSchema: shape({
      id: { type: "string" },
      name: { type: "string" },
      status: { type: "string" },
      address: { type: "string" },
    }),
  },
  {
    name: "draft_edit_style",
    title: "Draft a new edit style",
    description:
      'Saves a new edit style the person described, such as "calm, warm, captions at the top, no sounds", when none of the team\'s edit styles fits (search_styles with kind edit_style). An edit style sets the whole edit at once for the Edit In A Style step: how tight the cut is, the captions, a motion style, how much B-Roll, the colour, the sounds and music. Brand colours, fonts and logo never go in it: the brand kit fills them when a video runs. It is saved as a draft that a team owner or admin approves on its page (a draft just for the person is theirs to approve).',
    inputSchema: {
      type: "object",
      properties: {
        name: { type: "string", maxLength: 60, description: "In Title Case, our own words." },
        summary: { type: "string", maxLength: 300, description: "What the edit is like." },
        when_to_use: { type: "string", maxLength: 300 },
        when_not_to: { type: "string", maxLength: 300 },
        filmed: {
          type: "string",
          maxLength: 30,
          description: "What it is filmed for, like Sit-down, Phone, Podcast or Any.",
        },
        tags: { type: "array", items: { type: "string" }, maxItems: 10 },
        pace: {
          type: "string",
          enum: [...EDIT_PACES],
          description: "How tight the cut is: gentle keeps breaths, tightest cuts every pause.",
        },
        captions: {
          type: "string",
          description:
            "none, team (the team's own caption style), Clean, Bold highlight, Karaoke, One word, or one of the team's caption styles by name.",
        },
        graphics: {
          type: "string",
          description:
            "A motion style's id from search_styles with kind motion_preset (like builtin:motion_preset/calm-creator), or none.",
        },
        plan: { type: "boolean", description: "Graphics planned by AI on the words said." },
        behind: { type: "boolean", description: "Big words behind the speaker." },
        punch_ins: { type: "boolean", description: "A punch-in as each graphic lands." },
        broll: { type: "string", enum: [...EDIT_BROLL], description: "How often B-Roll cuts in." },
        broll_look: { type: "string", enum: ["full", "window"] },
        grade: {
          type: "object",
          properties: {
            brightness: { type: "number", minimum: -0.3, maximum: 0.3 },
            contrast: { type: "number", minimum: 0.6, maximum: 1.6 },
            saturation: { type: "number", minimum: 0, maximum: 2 },
            warmth: { type: "number", minimum: -1, maximum: 1 },
          },
          additionalProperties: false,
        },
        sounds: { type: "string", enum: [...EDIT_SOUNDS], description: "Whooshes and hits." },
        music: { type: "boolean", description: "A music bed from the brand kit." },
        shapes: { type: "array", items: { type: "string", enum: [...EDIT_SHAPES] } },
        for: {
          type: "string",
          enum: ["team", "me"],
          description: "team unless it is only for the person.",
        },
      },
      required: ["name", "summary", "when_to_use"],
      additionalProperties: false,
    },
    readOnly: false,
    destructive: false,
    icons: icon("swatch-book"),
    outputSchema: shape({
      id: { type: "string" },
      name: { type: "string" },
      status: { type: "string" },
      address: { type: "string" },
    }),
  },
  {
    name: "ask_for_help",
    title: "Ask takewon support",
    description:
      "Sends a help request to the people who run takewon, as the person, when something is broken or you can't do what they need with the other tools. Only when the person asked for help from a human or agreed to it: show them the subject and message first. Write it as they would, in plain words: what they tried, what happened and what they expected, with names of automations and runs. Their team and latest runs travel with it. The answer reaches them in takewon's Get Help and by email; give them the address.",
    inputSchema: {
      type: "object",
      properties: {
        subject: { type: "string", maxLength: 200, description: "One short line." },
        message: { type: "string", maxLength: 10000 },
        category: {
          type: "string",
          enum: SUPPORT_CATEGORY_IDS,
          description: SUPPORT_CATEGORIES.map((c) => `${c.id}: ${c.title}`).join("; "),
        },
      },
      required: ["subject", "message", "category"],
      additionalProperties: false,
    },
    readOnly: false,
    icons: icon("life-buoy"),
    outputSchema: shape({
      number: { type: "integer", description: "The request's number, to quote." },
      address: { type: "string", description: "The request in takewon, where the answer shows." },
    }),
  },
];

/** Slash commands: ready-made requests the person picks from the chat app's menu. */
export const PROMPTS: McpPrompt[] = [
  {
    name: "whats_waiting",
    title: "What's waiting for me",
    description: "Runs waiting for an approval, with the names of the files to look at.",
    icons: icon("inbox"),
    text: () =>
      "Show me what's waiting in takewon for an approval. For each one, say which automation, since when, who is asked and what the files are. Don't decide any yourself: I'll say which to approve or send back.",
  },
  {
    name: "run_automation",
    title: "Run an automation",
    description: "Runs one of the team's automations on a file and follows the run.",
    arguments: [
      { name: "automation", description: "Which automation, by name.", required: true },
      { name: "file", description: "An upload's name or a link. Left out: ask me." },
    ],
    icons: icon("play"),
    text: (args) =>
      `Run my takewon automation "${args.automation}" on ${
        args.file ? `"${args.file}"` : "a file: ask me which one"
      }. Then show me how the run goes and the files it makes.`,
  },
  {
    name: "build_automation",
    title: "Build an automation",
    description: "Builds a new automation from what you want it to do, kept as a draft.",
    arguments: [{ name: "goal", description: "What it should do, in your words.", required: true }],
    icons: icon("layout-template"),
    text: (args) =>
      `Build me a takewon automation that ${args.goal}. Read the content-automations skill first. Keep it as a draft, tell me in plain words what it will do and what starts it, and try it on a file before you publish it or switch it on.`,
  },
  {
    name: "how_runs_went",
    title: "How my runs went",
    description: "The latest runs and how each went, with what to fix in any that failed.",
    arguments: [{ name: "automation", description: "Only this automation, by name." }],
    icons: icon("history"),
    text: (args) =>
      `Show my latest takewon runs${
        args.automation ? ` of "${args.automation}"` : ""
      } and how each went. For any that failed, say which step, why, and what to change.`,
  },
];
