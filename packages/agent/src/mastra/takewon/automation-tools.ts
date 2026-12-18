import { createTool } from "@mastra/core/tools";
import { z } from "zod";
import { dashFor, dash, plainError } from "./convex";
import { rememberMade, workingAutomationOf } from "./session-store";
import { automationId, described, need, userOf } from "./tool-context";
import { triggerAsSent } from "./trigger-shape";

export const dashOverview = createTool({
  id: "dash_overview",
  description:
    "Where the person is in the dashboard: the automation open on their screen (if any) and every automation their team has, with whether each is on and how its last run went. Call this first when you don't know what they are looking at.",
  inputSchema: z.object({}),
  outputSchema: z.object({
    openAutomationId: z.string().nullable(),
    automations: z.array(
      z.object({
        id: z.string(),
        name: z.string(),
        on: z.boolean(),
        steps: z.number(),
        startsWith: z.string(),
        lastRun: z.string().nullable(),
      }),
    ),
  }),
  execute: async (_input, ctx) => {
    const { client, session } = dashFor(userOf(ctx));
    if (!session.organizationId) {
      return { openAutomationId: workingAutomationOf(session), automations: [] };
    }
    try {
      const rows = (await client.query(dash.automations.automations.list, {
        organizationId: session.organizationId,
      })) as {
        _id: string;
        name: string;
        enabled: boolean;
        stepCount: number;
        trigger: { kind: string };
        moreTriggers?: { kind: string }[];
        lastRun: { status: string } | null;
      }[];
      return {
        openAutomationId: workingAutomationOf(session),
        automations: rows.map((row) => ({
          id: row._id,
          name: row.name,
          on: row.enabled,
          steps: row.stepCount,
          startsWith: [row.trigger, ...(row.moreTriggers ?? [])]
            .map((each) => each.kind)
            .join(", "),
          lastRun: row.lastRun?.status ?? null,
        })),
      };
    } catch (caught) {
      throw new Error(plainError(caught));
    }
  },
});

export const describeAutomation = createTool({
  id: "describe_automation",
  description:
    "Read an automation as short text: what starts it, each step in running order with its id and settings, what still stops it running, and whether it is on. Always read before you change one.",
  inputSchema: z.object({ automationId }),
  outputSchema: described,
  execute: async (input, ctx) => {
    const { client, session } = dashFor(userOf(ctx));
    const id = need(input.automationId, workingAutomationOf(session));
    try {
      const result = await client.query(dash.automations.automations.describe, {
        automationId: id,
      });
      return { automationId: id, ...result };
    } catch (caught) {
      throw new Error(plainError(caught));
    }
  },
});

export const listStepTypes = createTool({
  id: "list_step_types",
  description:
    "Every kind of trigger and step an automation can be built from, one line each: its type name, what it takes and gives, and what it does. Pass a type to get the settings that one accepts instead.",
  inputSchema: z.object({
    type: z
      .string()
      .optional()
      .describe('A type name from the list, such as "step:video-caption", for its settings.'),
  }),
  outputSchema: z.object({ index: z.string().optional(), type: z.unknown().optional() }),
  execute: async ({ type }, ctx) => {
    // Asked of the dashboard, not bundled here, so the agent always sees the step types
    // the running dashboard really has.
    const { client, session } = dashFor(userOf(ctx));
    // With the team, so its own steps (save_team_step) are listed too.
    const team = session.organizationId ? { organizationId: session.organizationId } : {};
    try {
      return await client.query(
        dash.automations.automations.nodeTypes,
        type ? { type, ...team } : team,
      );
    } catch (caught) {
      throw new Error(plainError(caught));
    }
  },
});

export const platformGuide = createTool({
  id: "platform_guide",
  description:
    'What each platform takes: video length, shape and picture size, file format and size, caption and title limits, cover, and what works there, from the platforms\' own published specs. Pass the platforms you are building for (names as in the Clips step, such as "Instagram Reels" or "YouTube"), or nothing for all of them.',
  inputSchema: z.object({
    platforms: z
      .array(z.string())
      .optional()
      .describe(
        'Platform names, such as ["TikTok", "YouTube Shorts"]. Leave out for every platform.',
      ),
  }),
  outputSchema: z.object({ text: z.string(), unknown: z.array(z.string()) }),
  execute: async ({ platforms }, ctx) => {
    const { client } = dashFor(userOf(ctx));
    try {
      return (await client.query(
        dash.automations.automations.platformGuide,
        platforms?.length ? { platforms } : {},
      )) as { text: string; unknown: string[] };
    } catch (caught) {
      throw new Error(plainError(caught));
    }
  },
});

export const motionGuide = createTool({
  id: "motion_guide",
  description:
    "The motion graphics preset styles (id, name, what each is best for, its look, pieces and sound) and the pieces they draw. Read it before setting a Motion Graphics step's style to a preset, or when the person asks which styles there are.",
  inputSchema: z.object({}),
  outputSchema: z.object({ text: z.string() }),
  execute: async (_input, ctx) => {
    const { client } = dashFor(userOf(ctx));
    try {
      return (await client.query(dash.automations.automations.motionGuide, {})) as { text: string };
    } catch (caught) {
      throw new Error(plainError(caught));
    }
  },
});

/** When to add the motion graphics and sound effects steps, and where their style lives. */
export const MOTION_INSTRUCTIONS = `- Motion graphics and sound effects: Add Motion Graphics draws designed titles, the speaker's name, the numbers said, chapter cards and a follow card onto each video; Add Sound Effects adds sounds alone and leaves the picture as it is. Both place things by plain rules from the transcript, with no AI and no AI cost per video. Add them when the person asks for motion graphics, animated text, titles, a more edited or produced look, or sound effects; do not add them unasked.
- Plan Motion Graphics is the one AI step here: it reads each transcript and plans which graphics go where (keywords, numbers, quote cards, wipes where the talk moves on), and the Add Motion Graphics step after it draws that plan in the team's style. Add it only when the person asks for graphics picked by AI or chosen moment by moment, and say it uses AI on each video; otherwise leave the plain rules. Put it straight before Add Motion Graphics, and when the person says what to bring out (the numbers, the product's name, the strongest lines), put that in its lookFor setting.
- Order: put Chapters before them, so motion graphics get a card and sound effects a whoosh at each chapter. Steps that change the picture underneath, such as Follow the speaker, a layout or Add B-Roll, go before Add Motion Graphics so the graphics sit on top of the final picture. Add Motion Graphics already plays a sound with each piece, so use Add Sound Effects on its own when the person wants sounds without graphics, or set the Motion Graphics step's sounds to off when both are wanted, so sounds are not played twice.
- Style: the team's motion style lives in Settings > Motion (you are told it with the team's settings when it has one), and a step left on the team style uses it. When the person wants a different look for one automation, set the step's style to a preset id; read motion_guide to pick the one that fits and say which you picked. To change the style for every automation, send the person to Settings > Motion rather than setting it on each step. The name lower third and follow card need the speaker's name and the handle in Settings > Motion: if they are empty, tell the person those pieces are skipped until they fill them in.
- These steps run on the team's own toolkit. Never mention or suggest hosted, paid or outside motion graphics services.`;

const operation = z.discriminatedUnion("op", [
  z.object({
    op: z.literal("add"),
    type: z.string().describe("A type name from list_step_types."),
    id: z.string().optional(),
    after: z
      .string()
      .optional()
      .describe(
        "The id of the step this one follows. With neither after nor before, the new step is joined to nothing: it runs straight from what starts the automation.",
      ),
    before: z
      .string()
      .optional()
      .describe(
        "The id of the step this one goes in front of; it is put on the line into that step.",
      ),
    branch: z
      .string()
      .optional()
      .describe(
        'Which way out of the earlier step: "yes" or "no" after an If, or "failed" after a step that does work, for a step that runs only when that step fails and gets the files it was given.',
      ),
    settings: z.record(z.string(), z.unknown()).optional(),
    label: z.string().optional(),
    join: z
      .array(z.string())
      .optional()
      .describe(
        "Ids of more steps the new step also follows, besides after, to join branches back together. It waits until all of them have finished, then runs once with the files from all of them; a branch an If did not take is not waited for.",
      ),
  }),
  z.object({ op: z.literal("remove"), ids: z.array(z.string()) }),
  z.object({
    op: z.literal("connect"),
    source: z.string(),
    target: z.string(),
    branch: z
      .string()
      .optional()
      .describe(
        'Which way out of the earlier step: "yes" or "no" after an If, or "failed" after a step that does work, for a step that runs only when that step fails and gets the files it was given.',
      ),
  }),
  z.object({ op: z.literal("disconnect"), source: z.string(), target: z.string() }),
  z.object({
    op: z.literal("set"),
    id: z.string(),
    settings: z
      .record(z.string(), z.unknown())
      .describe("Merged into the step's settings. null clears one."),
  }),
  z.object({
    op: z.literal("use"),
    id: z.string(),
    field: z.string(),
    from: z
      .string()
      .describe('"auto", "trigger" (the file that started the run), or an earlier step id.'),
  }),
  z.object({ op: z.literal("rename"), id: z.string(), label: z.string() }),
  z.object({
    op: z.literal("meet"),
    id: z.string(),
    mode: z
      .enum(["all", "source", "position", "first"])
      .describe(
        'How a step treats files when two or more lines meet at it. "all" (the default) waits for every line, then works on all their files. "source" pairs each file from the first line with the file from the other line that started from the same upload, such as each clip with its own captions. "position" pairs the first file with the first file, the second with the second. "first" starts as soon as one line finishes and uses only its files. Pairing works only on a step that does work, not an If.',
      ),
  }),
  z.object({
    op: z.literal("switch"),
    id: z.string(),
    on: z
      .boolean()
      .describe(
        "false turns a step off: runs skip its work and hand its files straight on, keeping its settings. true turns it back on. An If cannot be turned off.",
      ),
  }),
  z
    .object({ op: z.literal("duplicate"), ids: z.array(z.string()).min(1) })
    .describe(
      "Copies these steps, with the lines between them and their settings, and puts the copy beside them: fed by whatever feeds the originals, with nothing after it yet. Connect what should follow it.",
    ),
  z.object({
    op: z.literal("trigger"),
    trigger: z
      .object({ kind: z.string() })
      .passthrough()
      .describe(
        'What starts the automation: kind is the trigger type from list_step_types without "trigger:" (so "upload" for trigger:upload), plus that type\'s settings.',
      ),
    id: z
      .string()
      .optional()
      .describe(
        'Which trigger to change, when it has several ("__trigger_2" and up). The first when left out.',
      ),
  }),
  z
    .object({
      op: z.literal("addTrigger"),
      trigger: z
        .object({ kind: z.string() })
        .passthrough()
        .describe("Another thing that starts the same automation, like the trigger in op trigger."),
      starts: z
        .array(z.string())
        .optional()
        .describe("Ids of steps nothing else feeds that this trigger starts too."),
    })
    .describe(
      'Adds another trigger, with the id "__trigger_2" (then 3 and up). Each run does only the steps its trigger starts: add steps with after set to its id for its own branch, or connect its id to a step nothing else feeds to share steps. All triggers share one on/off switch.',
    ),
  z.object({ op: z.literal("removeTrigger"), id: z.string() }),
  z.object({ op: z.literal("name"), name: z.string() }),
  z.object({ op: z.literal("tidy") }),
]);

/**
 * A change as Takewon takes it. A trigger is checked and filled in here (trigger-shape.ts):
 * the step list names triggers "trigger:upload" and so on, and a model reasonably sends
 * that name as the kind; an upload trigger with no file type takes any file; and a wrong
 * one comes back with what is wrong, where Convex would only say "Server Error".
 */
export function asSent(op: z.infer<typeof operation>): z.infer<typeof operation> {
  if (op.op !== "trigger" && op.op !== "addTrigger") return op;
  return { ...op, trigger: triggerAsSent(op.trigger) };
}

export const changeAutomation = createTool({
  id: "change_automation",
  description:
    "Change an automation: add, remove, connect or re-set steps, change what starts it, rename it. Send every change for one request together; they are made in order and either all are saved or none. Leave file settings empty: each step takes the nearest fitting file before it by itself, and brand settings (logo, colour, font, music) come from the team. Returns the automation as it now reads and what still stops it running.",
  inputSchema: z.object({ automationId, operations: z.array(operation).min(1).max(100) }),
  outputSchema: described,
  execute: async (input, ctx) => {
    const { client, session } = dashFor(userOf(ctx));
    const id = need(input.automationId, workingAutomationOf(session));
    try {
      const result = await client.mutation(dash.automations.automations.change, {
        automationId: id,
        operations: input.operations.map(asSent),
      });
      return { automationId: id, ...result };
    } catch (caught) {
      throw new Error(plainError(caught));
    }
  },
});

export const createAutomation = createTool({
  id: "create_automation",
  description:
    "Make a new, empty automation for the team (switched off) and return its id. Then build it with change_automation, passing that id.",
  inputSchema: z.object({ name: z.string().min(1).max(80) }),
  outputSchema: z.object({ automationId: z.string(), address: z.string() }),
  execute: async ({ name }, ctx) => {
    const { client, session } = dashFor(userOf(ctx));
    if (!session.organizationId) {
      throw new Error("takewon has not said which team is open. Ask the person to open takewon.");
    }
    try {
      const id = (await client.mutation(dash.automations.automations.create, {
        organizationId: session.organizationId,
        name,
      })) as string;
      rememberMade(userOf(ctx) ?? "", id);
      return { automationId: id, address: `/automations/${id}` };
    } catch (caught) {
      throw new Error(plainError(caught));
    }
  },
});

export const switchAutomation = createTool({
  id: "switch_automation",
  description:
    "Switch an automation on, so its trigger starts it with nobody logged in, or off. It can only be switched on once describe_automation reports no problems.",
  inputSchema: z.object({ automationId, on: z.boolean() }),
  outputSchema: z.object({ automationId: z.string(), on: z.boolean() }),
  execute: async (input, ctx) => {
    const { client, session } = dashFor(userOf(ctx));
    const id = need(input.automationId, workingAutomationOf(session));
    try {
      await client.mutation(dash.automations.automations.setEnabled, {
        automationId: id,
        enabled: input.on,
      });
      return { automationId: id, on: input.on };
    } catch (caught) {
      throw new Error(plainError(caught));
    }
  },
});
