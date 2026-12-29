import { FINISH_CHOICES } from "./chain";
import type { NodeType } from "./registry-types";
import { MIN_INTERVAL_MINUTES } from "./schedule";

const fileType = {
  type: "string",
  enum: ["any", "video", "audio", "image"],
  default: "any",
  description: "Only files of this kind start the automation.",
};

export const TRIGGERS: NodeType[] = [
  {
    type: "trigger:manual",
    role: "trigger",
    group: "trigger",
    title: "Run by hand",
    description: "Starts only when someone presses Run now, with the file they give it.",
    takes: "nothing",
    gives: "file",
    settings: { type: "object", properties: {} },
    automatic: null,
  },
  {
    type: "trigger:upload",
    role: "trigger",
    group: "trigger",
    title: "New upload",
    description:
      "Starts by itself each time someone on the team uploads a file. The run is handed the file's details (duration, width, height, fps, codecs, whether it has sound), and can be limited to files of a certain length, from one place, or whose name holds a word.",
    takes: "nothing",
    gives: "file",
    settings: {
      type: "object",
      properties: {
        fileType,
        minSeconds: {
          type: "number",
          minimum: 0,
          description:
            "Only files at least this many seconds long start the automation. The length is read from the file when it is uploaded; a file whose length cannot be read does not start it.",
        },
        maxSeconds: {
          type: "number",
          minimum: 0,
          description: "Only files at most this many seconds long start the automation.",
        },
        from: {
          type: "string",
          enum: ["zoom", "microsoft", "google_meet", "google_drive", "dropbox", "onedrive", "here"],
          description:
            'Only files that came from this place start the automation: a connected Zoom, Microsoft Teams, Google Meet, Google Drive, Dropbox or OneDrive, or "here" for files sent in takewon (this computer, a link or a chat app). Leave it out for any place.',
        },
        nameHas: {
          type: "array",
          items: { type: "string" },
          description:
            'Only files whose name holds one of these words, in any case, start the automation, for example ["call", "coaching"]. Use it with from to keep two automations on the same uploads apart, such as coaching calls and course lessons. Leave it out for any name.',
        },
      },
      required: ["fileType"],
    },
    automatic: null,
  },
  {
    type: "trigger:folder",
    role: "trigger",
    group: "trigger",
    title: "Watched folder",
    description:
      "Starts by itself each time a new file lands in a folder of the team's own bucket. Checked every minute.",
    takes: "nothing",
    gives: "file",
    settings: {
      type: "object",
      properties: {
        prefix: {
          type: "string",
          description:
            'The folder to watch, for example "Source Videos/". Empty watches the whole bucket.',
        },
        fileType,
        layout: {
          type: "string",
          enum: ["creators"],
          description:
            'Set to "creators" when the folder holds one folder per creator, each with hooks/, body/ and optionally endings/ inside: each creator\'s takes then start one run together, a few minutes after the last one lands, with the hook and ending variants step given every take. Leave it out for one run per new file.',
        },
      },
      required: ["prefix", "fileType"],
    },
    automatic: null,
  },
  {
    type: "trigger:schedule",
    role: "trigger",
    group: "trigger",
    title: "Schedule",
    description: "Starts by itself on a timetable: every so many minutes, or every day at a time.",
    takes: "nothing",
    gives: "nothing",
    settings: {
      type: "object",
      properties: {
        schedule: {
          description: "When it runs: every so many minutes, or once a day at a set time.",
          oneOf: [
            {
              type: "object",
              properties: {
                mode: { const: "interval", description: "Every so many minutes." },
                minutes: {
                  type: "number",
                  minimum: MIN_INTERVAL_MINUTES,
                  description: "How many minutes between runs.",
                },
              },
              required: ["mode", "minutes"],
            },
            {
              type: "object",
              properties: {
                mode: { const: "daily", description: "Once a day at a set time." },
                time: { type: "string", description: "24-hour time, for example 09:30." },
                timeZone: { type: "string", description: "For example America/Los_Angeles." },
              },
              required: ["mode", "time", "timeZone"],
            },
          ],
        },
      },
      required: ["schedule"],
    },
    automatic: null,
  },
  {
    type: "trigger:webhook",
    role: "trigger",
    group: "trigger",
    title: "Webhook",
    description:
      "Starts when another system calls the automation's own address. A file_url in the call becomes the file to work on.",
    takes: "nothing",
    gives: "file",
    settings: { type: "object", properties: {} },
    automatic: null,
  },
  {
    type: "trigger:finished",
    role: "trigger",
    group: "trigger",
    title: "Another automation finishes",
    description:
      "Starts by itself each time a run of another of the team's automations ends: after it works, after it fails, or both. The files that run finished with become the files to work on; after a failure, the files it started with.",
    takes: "nothing",
    gives: "files",
    settings: {
      type: "object",
      properties: {
        automationId: {
          type: "string",
          description:
            "The id of the automation to follow, from the team's list of automations. Not this automation itself.",
        },
        when: {
          type: "string",
          enum: [...FINISH_CHOICES],
          default: "done",
          description:
            "done: after its run works. failed: after it fails. either: after every run.",
        },
      },
      required: ["automationId", "when"],
    },
    automatic: null,
  },
];

/** Runs another automation, like a step; see chain.ts. */
export const RUN_AUTOMATION: NodeType = {
  type: "automation",
  role: "action",
  group: "logic",
  title: "Run an automation",
  description:
    "Hands the files that reach it to another of the team's automations and starts that one's published version. It waits for that run to finish and hands on the files it finished with, or, with wait off, just starts it and hands its own files straight on. Automations cannot start each other in a loop.",
  takes: "files",
  gives: "files",
  settings: {
    type: "object",
    properties: {
      automation: {
        type: "string",
        description:
          "The id of the automation to run, from the team's list of automations. Not this automation itself.",
      },
      wait: {
        type: "boolean",
        default: true,
        description:
          "True: wait for the other run and hand on its finished files. False: start it and carry on at once.",
      },
    },
    required: ["automation"],
  },
  ask: ["automation"],
  automatic: null,
};
