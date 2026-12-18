import { OPERATION_SCHEMA, RUN_APP_URI } from "./mcpContent";
import { icon } from "./mcpIcons";
import type { McpTool } from "./mcpServer";

const automationId = { type: "string", description: "From list_automations or create_automation." };
export const projectId = { type: "string", description: "From list_projects." };
/** A storyboard's script, as write_storyboard takes it. */
export const SCRIPT_FORM =
  'Write "## Chapter title" lines, then one take a line as "[Scene · Part] The line said.", such as "[Full Screen] Hello and welcome." or "[Panel · Graphic] Three things changed." Scenes are Full Screen, Panel, Centre, Full Graphic and Circle; parts are Graphic, Page recording and Your screen; add "· No voice" for a line shown only as a graphic. Keep each line to one or two spoken sentences.';

/** An object's fields, for an output schema. Nothing is required, so extra fields still fit. */
export const shape = (properties: Record<string, unknown>) => ({ type: "object", properties });
export const list = (item: Record<string, unknown>) =>
  shape({ items: { type: "array", items: item } });
export const textOrNull = { type: ["string", "null"] };
const files = { type: "array", items: { type: "string" }, description: "Links to the files." };
const RUN_LINE = shape({
  run_id: { type: "string" },
  automation_id: { type: "string" },
  automation: { type: "string" },
  status: { type: "string", enum: ["running", "waiting", "done", "failed", "cancelled"] },
  started_at: { type: "string" },
  finished_at: textOrNull,
  error: { type: ["string", "null"] },
  address: { type: "string", description: "The run in the dashboard." },
});
const APPROVAL = shape({
  approval_id: { type: "string" },
  step: { type: "string" },
  waiting_since: { type: "string" },
  asked: { type: ["string", "array"], items: { type: "string" } },
  you_may_decide: { type: "boolean" },
  decide_by: textOrNull,
  when_time_up: textOrNull,
  files,
});

/** The tools that build and run automations, approvals and workflows. */
export const AUTOMATION_TOOLS: McpTool[] = [
  {
    name: "list_automations",
    title: "List automations",
    description:
      "The team's automations: id, name, whether it is on, what usually starts it, whether it has an unpublished draft, and its latest run.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    readOnly: true,
    icons: icon("workflow"),
    outputSchema: list(
      shape({
        automation_id: { type: "string" },
        name: { type: "string" },
        on: { type: "boolean" },
        starts_with: { type: "string" },
        steps: { type: "integer" },
        has_draft: { type: "boolean" },
        address: { type: "string" },
        latest_run: { anyOf: [RUN_LINE, { type: "null" }] },
      }),
    ),
  },
  {
    name: "describe_automation",
    title: "Describe an automation",
    description:
      "An automation as text: what starts it, each step in running order with its id, and what still stops it running. Read this before changing one. Shows the draft when there is one.",
    inputSchema: {
      type: "object",
      properties: { automation_id: automationId },
      required: ["automation_id"],
      additionalProperties: false,
    },
    readOnly: true,
    icons: icon("file-text"),
  },
  {
    name: "list_step_types",
    title: "List step types",
    description:
      "Read only. Lists every kind of trigger and step an automation can be built from, one line each. describe_step_type gives the settings of one kind.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    readOnly: true,
    icons: icon("blocks"),
  },
  {
    name: "describe_step_type",
    title: "Describe a step type",
    description:
      "Read only. Gives the settings one kind of trigger or step takes, with what each one does, before you add a step of that kind with change_automation.",
    inputSchema: {
      type: "object",
      properties: {
        type: {
          type: "string",
          minLength: 1,
          description:
            'A kind as list_step_types names it, such as "step:video-caption" or "trigger:upload".',
        },
      },
      required: ["type"],
      additionalProperties: false,
    },
    readOnly: true,
    icons: icon("blocks"),
  },
  {
    name: "create_automation",
    title: "Create an automation",
    description:
      "Makes a new, empty automation for the team, switched off, and returns its id and dashboard address. Build it with change_automation.",
    inputSchema: {
      type: "object",
      properties: { name: { type: "string", minLength: 1, maxLength: 80 } },
      required: ["name"],
      additionalProperties: false,
    },
    readOnly: false,
    destructive: false,
    icons: icon("plus"),
    outputSchema: shape({ automation_id: { type: "string" }, address: { type: "string" } }),
  },
  {
    name: "set_up_follow_on",
    title: "Set up a follow-on automation",
    description:
      "Makes one of the ready-made follow-ons that describe_automation lists under followOns, wired to start by itself when that automation finishes. It is switched on straight away unless something it needs is missing, which problem then says. Returns its id and dashboard address.",
    inputSchema: {
      type: "object",
      properties: {
        automation_id: automationId,
        follow_on: {
          type: "string",
          description: "The id of a follow-on from describe_automation's followOns.",
        },
      },
      required: ["automation_id", "follow_on"],
      additionalProperties: false,
    },
    readOnly: false,
    destructive: false,
    icons: icon("git-branch-plus"),
  },
  {
    name: "change_automation",
    title: "Change an automation",
    description:
      "Edits the draft of one automation. operations lists the edits for one request, each one of the shapes in its schema (add, remove, connect, disconnect, set, use, rename, meet, switch or duplicate steps; set, add or remove what starts it; rename it; tidy it); they are made in order and all are kept or none. It changes only the draft; the published version keeps running until publish_automation (or someone in the dashboard) publishes the draft. Leave file settings empty: each step takes the nearest fitting file before it, and brand settings come from the team. Returns the automation as it now reads and what still stops it running.",
    inputSchema: {
      type: "object",
      properties: {
        automation_id: automationId,
        operations: { type: "array", minItems: 1, maxItems: 100, items: OPERATION_SCHEMA },
      },
      required: ["automation_id", "operations"],
      additionalProperties: false,
    },
    readOnly: false,
    icons: icon("pencil"),
  },
  {
    name: "publish_automation",
    title: "Publish an automation",
    description:
      'Makes an automation\'s draft its live version, so its next runs use the changes. An automation that is on stays on; a draft that could not run is refused and the live version carries on. Try the draft first (start_automation with version "draft") and publish when the person is happy with it.',
    inputSchema: {
      type: "object",
      properties: { automation_id: automationId },
      required: ["automation_id"],
      additionalProperties: false,
    },
    readOnly: false,
    icons: icon("upload"),
    outputSchema: shape({
      automation_id: { type: "string" },
      published: { type: "boolean" },
      on: { type: "boolean" },
      address: { type: "string" },
    }),
  },
  {
    name: "switch_automation",
    title: "Switch an automation on or off",
    description:
      "Switches an automation on, so what starts it (an upload, a folder, a schedule and so on) runs it by itself, or off. Switching on refuses, saying why, while something stops it running.",
    inputSchema: {
      type: "object",
      properties: { automation_id: automationId, on: { type: "boolean" } },
      required: ["automation_id", "on"],
      additionalProperties: false,
    },
    readOnly: false,
    icons: icon("power"),
    outputSchema: shape({
      automation_id: { type: "string" },
      on: { type: "boolean" },
      address: { type: "string" },
    }),
  },
  {
    name: "list_uploads",
    title: "List uploads",
    description: "The team's uploaded files, newest first, with the id start_automation takes.",
    inputSchema: {
      type: "object",
      properties: { limit: { type: "integer", minimum: 1, maximum: 50, default: 20 } },
      additionalProperties: false,
    },
    readOnly: true,
    icons: icon("folder-open"),
    outputSchema: list(
      shape({
        upload_id: { type: "string" },
        name: { type: "string" },
        type: { type: "string" },
        size_bytes: { type: "number" },
        seconds: { type: ["number", "null"] },
        uploaded_at: { type: "string" },
      }),
    ),
  },
  {
    name: "start_automation",
    title: "Start an automation",
    description:
      'Starts one run of one of the team\'s automations now, whether it is on or off, on one file: an upload (upload_id from list_uploads) or a file link (file_url). Given neither, the run starts without a file, except in chat apps that show forms, where the person picks the file before it starts. It runs the published version; pass version "draft" to try unpublished changes. In ChatGPT it runs only automations made of editing steps that have their own tool here. Returns the run, for check_run.',
    inputSchema: {
      type: "object",
      properties: {
        automation_id: automationId,
        upload_id: { type: "string", description: "One of the team's uploads, from list_uploads." },
        file_url: { type: "string", description: "Or a link to a file, starting with https://." },
        version: {
          type: "string",
          enum: ["live", "draft"],
          default: "live",
          description: '"live" runs the published version; "draft" tries unpublished changes.',
        },
      },
      required: ["automation_id"],
      additionalProperties: false,
    },
    readOnly: false,
    openWorld: true,
    appUri: RUN_APP_URI,
    icons: icon("play"),
    outputSchema: shape({
      run_id: { type: "string" },
      automation: { type: "string" },
      status: { type: "string" },
      address: { type: "string" },
    }),
  },
  {
    name: "check_run",
    title: "Check a run",
    description:
      "How a run is going: running, waiting (for an approval), done, failed or cancelled; each step; and the names of the files it finished, which open in takewon at its address.",
    inputSchema: {
      type: "object",
      properties: { run_id: { type: "string" } },
      required: ["run_id"],
      additionalProperties: false,
    },
    readOnly: true,
    appUri: RUN_APP_URI,
    icons: icon("activity"),
    outputSchema: {
      ...RUN_LINE,
      properties: {
        ...RUN_LINE.properties,
        steps: {
          type: "array",
          items: shape({
            step: { type: "string" },
            status: { type: "string" },
            error: textOrNull,
            files: { type: "integer" },
          }),
        },
        files,
        approval: { anyOf: [APPROVAL, { type: "null" }] },
      },
    },
  },
  {
    name: "list_runs",
    title: "List runs",
    description: "The team's latest runs, newest first, optionally of one automation.",
    inputSchema: {
      type: "object",
      properties: {
        automation_id: { type: "string" },
        limit: { type: "integer", minimum: 1, maximum: 50, default: 10 },
      },
      additionalProperties: false,
    },
    readOnly: true,
    icons: icon("history"),
    outputSchema: list(RUN_LINE),
  },
  {
    name: "list_approvals",
    title: "List approvals",
    description:
      "Runs waiting at an Approval step or a workflow's review: which automation, since when, who is asked, whether the person you act for may decide, and the names of the files to look at, which open in takewon at its address.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    readOnly: true,
    appUri: RUN_APP_URI,
    icons: icon("list-checks"),
    outputSchema: shape({
      approvals: {
        type: "array",
        items: {
          ...APPROVAL,
          properties: {
            ...APPROVAL.properties,
            run_id: { type: "string" },
            automation: { type: "string" },
            address: { type: "string" },
          },
        },
      },
    }),
  },
  {
    name: "decide_approval",
    title: "Approve or send back",
    description:
      "Approves a waiting approval, so the run carries on with those files, or sends it back, which stops it there. Only when the person has said which: an approval is their check, so never decide one by yourself. The same people may decide as in the dashboard. A reason given when sending back shows on the run.",
    inputSchema: {
      type: "object",
      properties: {
        approval_id: { type: "string", description: "From list_approvals or check_run." },
        decision: { type: "string", enum: ["approve", "send_back"] },
        reason: {
          type: "string",
          maxLength: 500,
          description:
            "When sending back: what should change, in the person's words. Left out, a chat app that shows forms asks the person.",
        },
      },
      required: ["approval_id", "decision"],
      additionalProperties: false,
    },
    readOnly: false,
    icons: icon("circle-check"),
    outputSchema: shape({
      approval_id: { type: "string" },
      run_id: { type: "string" },
      decided: { type: "string", enum: ["approved", "sent back"] },
    }),
  },
  {
    name: "list_workflows",
    title: "List workflows",
    description:
      "The team's workflows: chains of linked automations with one review before their files go out. For each: its kind of work, client, whether it is on, who reviews and any time limit, and its automations, with where the review happens.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    readOnly: true,
    icons: icon("git-fork"),
  },
  {
    name: "set_up_workflow",
    title: "Set up a workflow",
    description:
      "Makes the chain an automation is part of (it and every automation linked to it) into a workflow, or changes the workflow it is already in. While the review is on, Approval steps inside the chain are passed through and one review happens just before the last automations' files go out. Client work, UGC and your own content come with the review on; a quick personal job without. Leave out anything that should stay as it is.",
    inputSchema: {
      type: "object",
      properties: {
        automation_id: automationId,
        name: { type: "string", minLength: 1, maxLength: 80 },
        kind: {
          type: "string",
          enum: ["client", "ugc", "own", "quick"],
          description:
            "client: client work. ugc: UGC and ads. own: your own content. quick: a quick personal job. Changing it switches the review to that kind's default unless review.on is sent too.",
        },
        client_id: {
          type: ["string", "null"],
          description: "A client of the team, or null for the team itself.",
        },
        review: {
          type: "object",
          properties: {
            on: { type: "boolean" },
            reviewers: {
              type: "array",
              items: { type: "string" },
              description: "User ids of who decides. Empty: anyone on the team.",
            },
            time_limit: {
              type: "number",
              minimum: 0,
              description: "Decide by itself after this long; 0 waits until someone decides.",
            },
            time_limit_unit: { type: "string", enum: ["hours", "days"] },
            when_time_up: { type: "string", enum: ["reject", "approve"] },
          },
          additionalProperties: false,
        },
      },
      required: ["automation_id"],
      additionalProperties: false,
    },
    readOnly: false,
    icons: icon("settings-2"),
  },
  {
    name: "switch_workflow",
    title: "Switch a workflow on or off",
    description:
      "Switches every automation in a workflow on or off together. Switching on refuses, naming the automation, while one of them still has a problem.",
    inputSchema: {
      type: "object",
      properties: {
        workflow_id: { type: "string", description: "From list_workflows or set_up_workflow." },
        on: { type: "boolean" },
      },
      required: ["workflow_id", "on"],
      additionalProperties: false,
    },
    readOnly: false,
    icons: icon("power"),
  },
];
