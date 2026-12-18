export const MODERN_VERSION = "2026-07-28";
export const MODERN_VERSIONS = [MODERN_VERSION];
export const LEGACY_VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];

export const APPS_EXTENSION = "io.modelcontextprotocol/ui";
export const SKILLS_EXTENSION = "io.modelcontextprotocol/skills";
export const TASKS_EXTENSION = "io.modelcontextprotocol/tasks";
export const EVENTS_EXTENSION = "io.modelcontextprotocol/events";
export const APP_MIME_TYPE = "text/html;profile=mcp-app";

export const META_VERSION = "io.modelcontextprotocol/protocolVersion";
export const META_CAPABILITIES = "io.modelcontextprotocol/clientCapabilities";
export const META_SERVER_INFO = "io.modelcontextprotocol/serverInfo";

export type McpTool = {
  name: string;
  title: string;
  description: string;
  inputSchema: Record<string, unknown>;
  /** Whether the tool only reads, for clients that ask before running a tool that acts. */
  readOnly: boolean;
  /** Whether running it twice with the same arguments does nothing more. */
  idempotent?: boolean;
  /**
   * For a tool that acts: false when it only adds things (a new draft, a new run) and changes or
   * stops nothing that is there already. Left out, a tool that acts counts as changing things, so
   * chat apps ask before running it.
   */
  destructive?: boolean;
  /**
   * True when it reads something from outside takewon that the person names, such as a file link,
   * so directories see that it reaches the open web. Left out, it stays inside the team.
   */
  openWorld?: boolean;
  /** The `ui://` page that shows the tool's result, for clients with MCP Apps. */
  appUri?: string;
  /** The shape of what it returns (as `structuredContent`); a list is sent as `{ items }`. */
  outputSchema?: Record<string, unknown>;
  icons?: McpIcon[];
};

export type McpIcon = {
  src: string;
  mimeType?: string;
  sizes?: string[];
  theme?: "light" | "dark";
};

/** A slash command: a ready-made request the person picks from the chat app's menu. */
export type McpPrompt = {
  name: string;
  title: string;
  description: string;
  arguments?: { name: string; description: string; required?: boolean }[];
  icons?: McpIcon[];
  /** The request it puts in the chat, from the arguments the person gave. */
  text: (args: Record<string, string>) => string;
};

/** A link to a file a tool made, sent as a `resource_link` beside its result. */
export type McpLink = { uri: string; name: string; mimeType?: string };

/** One form for the person: a message and a few plain fields (strings, numbers, choices). */
export type McpForm = {
  message: string;
  fields: Record<string, Record<string, unknown>>;
  required?: string[];
};

/** What the person did with a form. */
export type McpAnswer = {
  action: "accept" | "decline" | "cancel";
  content: Record<string, unknown>;
};

/** What the client can do, for a tool to decide how to answer. */
export type McpCallContext = {
  /** It can show forms, so a tool may stop and ask the person. */
  forms: boolean;
  /** It follows tasks, so a long job may come back as one. */
  tasks: boolean;
  /** It shows MCP Apps pages. */
  apps: boolean;
  /** The person's answers to forms this call asked for before, by the form's key. */
  answers: Record<string, McpAnswer>;
};

/** A tool's answer meaning "ask the person first": the forms, by key. */
export class NeedsInput {
  constructor(readonly forms: Record<string, McpForm>) {}
}

/** A long job, as the chat app follows it. */
export type McpTask = {
  taskId: string;
  status: "working" | "input_required" | "completed" | "failed" | "cancelled";
  statusMessage?: string;
  createdAt: string;
  lastUpdatedAt: string;
  /** When completed: what the tool would have returned, and whether it went wrong. */
  result?: unknown;
  isError?: boolean;
  /** When input_required: forms for the person, by a key unique for the task's life. */
  forms?: Record<string, McpForm>;
};

/** A tool's answer meaning "this goes on for a while": the task to follow. */
export class StartedTask {
  constructor(readonly task: McpTask) {}
}

/** Team data an app can attach to the chat: listed entries, templates, and reading one. */
export type McpData = {
  list: () => Promise<Omit<McpResource, "text">[]>;
  templates: {
    uriTemplate: string;
    name: string;
    title: string;
    description: string;
    mimeType: string;
  }[];
  /** null when there is nothing at that address for this caller. */
  read: (uri: string) => Promise<McpResource | null>;
};

/** What to suggest for one argument of a prompt or a resource template. */
export type McpComplete = (
  ref: { type: "ref/prompt"; name: string } | { type: "ref/resource"; uri: string },
  argument: { name: string; value: string },
  known: Record<string, string>,
) => Promise<string[]>;

/** One kind of event, as events/list describes it. Only polling is offered. */
export type McpEventType = {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  payloadSchema: Record<string, unknown>;
};

export type McpEventOccurrence = {
  eventId: string;
  name: string;
  timestamp: string;
  data: Record<string, unknown>;
};

/** An events/* refusal with its own code (NotFound -32023, Forbidden -32024 and so on). */
export class EventRefused extends Error {
  constructor(
    readonly code: number,
    message: string,
  ) {
    super(message);
  }
}

export type McpEvents = {
  types: McpEventType[];
  /** Events after the cursor (null: start from now), oldest first, at most `most`. */
  poll: (request: {
    name: string;
    args: Record<string, unknown>;
    cursor: string | null;
    maxAgeMs: number | null;
    most: number;
  }) => Promise<{
    events: McpEventOccurrence[];
    cursor: string;
    truncated: boolean;
    hasMore: boolean;
  }>;
};

/** The server's side of tasks. Each throws ToolSaid when the task is not this caller's. */
export type McpTasks = {
  get: (taskId: string, context: McpCallContext) => Promise<McpTask | null>;
  update: (taskId: string, answers: Record<string, McpAnswer>) => Promise<void>;
  cancel: (taskId: string) => Promise<void>;
};

export type McpResource = {
  uri: string;
  name: string;
  title?: string;
  description?: string;
  mimeType: string;
  text: string;
  _meta?: Record<string, unknown>;
};

/** A skill: its SKILL.md and any other files, all under `skill://<name>/`. */
export type McpSkill = {
  name: string;
  description: string;
  files: McpResource[];
};

export type McpServer = {
  info: { name: string; title: string; version: string; icons?: McpIcon[]; websiteUrl?: string };
  instructions: string;
  tools: McpTool[];
  /** `ui://` pages for MCP Apps. */
  apps: McpResource[];
  skills: McpSkill[];
  prompts?: McpPrompt[];
  /**
   * Runs a tool; throwing ToolSaid gives the agent the message as a tool error. It may
   * return NeedsInput to ask the person first (only when the context allows forms), or
   * StartedTask (only when it allows tasks).
   */
  call: (name: string, args: Record<string, unknown>, context: McpCallContext) => Promise<unknown>;
  /** The files a tool's result links to, sent beside it as resource links. */
  links?: (result: unknown) => McpLink[];
  tasks?: McpTasks;
  data?: McpData;
  complete?: McpComplete;
  events?: McpEvents;
};

/** A tool's own error, said to the agent in plain words rather than as a protocol error. */
export class ToolSaid extends Error {}

export type McpReply = { status: number; body: Record<string, unknown> | null };
