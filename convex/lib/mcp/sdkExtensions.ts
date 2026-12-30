/**
 * The SDK's Tasks, Events and Skills extensions, backed by this server's own tasks, events
 * and skills. Each is built per request: the SDK's in-memory stores would not survive
 * between Convex requests, so every store here reads and writes through our functions.
 */

import { ProtocolError, ProtocolErrorCode, fromJsonSchema } from "@modelcontextprotocol/server";
import {
  EventsError,
  EventsExtension,
  type EventsErrorKind,
} from "@modelcontextprotocol/server/ext/events";
import { SkillCatalog, memorySkillFiles } from "@modelcontextprotocol/server/ext/skills";
import {
  type DetailedTask,
  type TaskStore,
  TasksExtension,
} from "@modelcontextprotocol/server/ext/tasks";
import {
  EVENT_POLL_MS,
  LIST_CACHE,
  answersOf,
  clientCapabilities,
  showsApps,
  showsForms,
  taskEntry,
} from "./entries";
import {
  EventRefused,
  ToolSaid,
  type McpServer,
  type McpEvents,
  type McpSkill,
  type McpTasks,
} from "./types";

/** Runs work that may throw ToolSaid, sending its words to the client as invalid params. */
async function said<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (caught) {
    if (caught instanceof ToolSaid)
      throw new ProtocolError(ProtocolErrorCode.InvalidParams, caught.message);
    throw caught;
  }
}

/**
 * Tasks over our runs. Our tools start a task themselves (StartedTask), so `create` is never
 * called: tools/call answers the started task, which the extension passes through. What the
 * client can show is read per request, as tasks/get may answer with a form.
 */
export function tasksExtension(server: McpServer, tasks: McpTasks): TasksExtension {
  let clientCan: unknown;
  const store: TaskStore = {
    create: () => {
      throw new Error("Tasks here start inside a tool call.");
    },
    get: async (taskId) => {
      const context = {
        forms: showsForms(clientCan),
        tasks: true,
        apps: showsApps(clientCan),
        answers: {},
      };
      const task = await said(() => tasks.get(taskId, context));
      return task ? (taskEntry(server, task) as DetailedTask) : undefined;
    },
    update: async (taskId, inputResponses) => {
      await said(() => tasks.update(taskId, answersOf(inputResponses)));
      return true;
    },
    cancel: async (taskId) => {
      await said(() => tasks.cancel(taskId));
      return true;
    },
  };
  return new TasksExtension(store, {
    defaultPollIntervalMs: 5_000,
    // Each team's runs are checked by our own functions, which know the caller.
    principal: (ctx) => {
      clientCan = clientCapabilities(ctx);
      return undefined;
    },
  });
}

const EVENT_KINDS: Record<number, EventsErrorKind> = {
  [-32602]: "invalidParams",
  [-32023]: "notFound",
  [-32024]: "forbidden",
  [-32025]: "resourceExhausted",
  [-32026]: "unsupported",
};

/** Events over our runs and approvals, offered by polling only: no stream, no webhook. */
export function eventsExtension(events: McpEvents): EventsExtension {
  const extension = new EventsExtension({
    defaultNextPollMs: EVENT_POLL_MS,
    pollSubscriptionTtlMs: EVENT_POLL_MS * 4,
  });
  for (const type of events.types) {
    extension.registerEvent(type.name, {
      description: type.description,
      inputSchema: fromJsonSchema<Record<string, unknown>>(type.inputSchema),
      payloadSchema: fromJsonSchema<Record<string, unknown>>(type.payloadSchema),
      delivery: { push: false, webhook: false },
      check: async (ctx, args, cursor) => {
        try {
          const polled = await events.poll({
            name: type.name,
            args,
            cursor,
            maxAgeMs: ctx.maxAgeMs && ctx.maxAgeMs > 0 ? ctx.maxAgeMs : null,
            most: Math.min(100, Math.max(1, Math.floor(ctx.maxEvents ?? 50))),
          });
          return { ...polled, nextPollMs: EVENT_POLL_MS };
        } catch (caught) {
          if (caught instanceof EventRefused) {
            throw new EventsError(EVENT_KINDS[caught.code] ?? "invalidParams", caught.message);
          }
          throw caught;
        }
      },
    });
  }
  return extension;
}

/** The skills, as the SDK's catalog serves them: skills/list, skills/get and skill:// files. */
export function skillsExtension(skills: McpSkill[]): Promise<SkillCatalog> {
  const files: Record<string, string> = {};
  for (const skill of skills) {
    for (const file of skill.files) files[file.uri.replace(/^skill:\/\//, "")] = file.text;
  }
  return SkillCatalog.load(memorySkillFiles(files), { cacheHint: LIST_CACHE });
}
