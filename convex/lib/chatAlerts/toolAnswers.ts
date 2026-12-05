// How a person answers, from a chat app, the agent asking to use a tool: what they typed
// in a form (Slack, Teams) or wrote in a reply (Discord, Telegram), read against the ask
// so only the settings the agent decided can change, and each new value has the right
// kind. Pure functions, so the tests check them without any app.
import type { AgentToolAsk, AgentToolAskSetting } from "@takewon/automation-core";

export type ToolAnswer =
  { approved: true; edits: Record<string, unknown> } | { approved: false; reason?: string };

type Read<T> = { ok: true; value: T } | { ok: false; problem: string };

/** A setting's value as a person reads it. */
export function shownValue(value: unknown): string {
  if (value === null || value === undefined || value === "") return "Not set";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (Array.isArray(value)) return value.map(String).join(", ");
  return typeof value === "object" ? JSON.stringify(value) : String(value);
}

/** The words of an ask: what the agent wants to use, on what, and what it chose. */
export function askLines(ask: AgentToolAsk): string[] {
  const files = ask.files.length ? ` on ${ask.files.join(", ")}` : "";
  return [
    `The agent wants to use ${ask.title}${files}.`,
    ...ask.settings.map((setting) => `${setting.label}: ${shownValue(setting.value)}`),
  ];
}

function orList(words: string[]): string {
  if (words.length <= 2) return words.join(" or ");
  return `${words.slice(0, -1).join(", ")} or ${words[words.length - 1]}`;
}

/** One typed value, as the kind of value the setting holds. Empty keeps the agent's. */
function readValue(setting: AgentToolAskSetting, raw: string): Read<unknown> | null {
  const text = raw.trim();
  if (text === "") return null;
  if (setting.choices.length > 0) {
    const choice = setting.choices.find((one) => one.toLowerCase() === text.toLowerCase());
    return choice !== undefined
      ? { ok: true, value: choice }
      : { ok: false, problem: `${setting.label} must be ${orList(setting.choices)}.` };
  }
  switch (setting.type) {
    case "number": {
      const number = Number(text);
      return Number.isFinite(number)
        ? { ok: true, value: number }
        : { ok: false, problem: `${setting.label} must be a number.` };
    }
    case "yes-no": {
      const word = text.toLowerCase();
      if (["yes", "true", "on"].includes(word)) return { ok: true, value: true };
      if (["no", "false", "off"].includes(word)) return { ok: true, value: false };
      return { ok: false, problem: `${setting.label} must be Yes or No.` };
    }
    case "list":
      return {
        ok: true,
        value: text
          .split(",")
          .map((one) => one.trim())
          .filter(Boolean),
      };
    default:
      return { ok: true, value: text };
  }
}

/**
 * Values typed in a chat app's form, keyed by setting name, as changes to what the
 * agent chose. Settings the agent did not decide, and values left as they were, are
 * not changes.
 */
export function editsFrom(
  ask: AgentToolAsk,
  values: Record<string, string>,
): Read<Record<string, unknown>> {
  const edits: Record<string, unknown> = {};
  for (const setting of ask.settings) {
    if (!setting.mayChange || !(setting.name in values)) continue;
    const read = readValue(setting, values[setting.name]);
    if (read === null) continue;
    if (!read.ok) return read;
    if (shownValue(read.value) === shownValue(setting.value)) continue;
    edits[setting.name] = read.value;
  }
  return { ok: true, value: edits };
}

/** How to answer by replying, for apps whose messages can't hold text boxes. */
export function replyHint(ask: AgentToolAsk): string {
  const first = ask.settings.find((setting) => setting.mayChange);
  const change = first ? `, or a new value, like "${first.label}: …"` : "";
  return `Or reply to this message with "No" and why${change}.`;
}

function sameName(typed: string, setting: AgentToolAskSetting): boolean {
  const plain = (text: string) =>
    text
      .toLowerCase()
      .replace(/[\s_]+/g, " ")
      .trim();
  return plain(typed) === plain(setting.label) || plain(typed) === plain(setting.name);
}

/**
 * A reply in Discord or Telegram: "No" (and why) says no; "Yes" approves; lines like
 * "End: 20" change those settings and approve.
 */
export function readReply(ask: AgentToolAsk, text: string): Read<ToolAnswer> {
  const said = text.trim();
  const no = /^(?:no|nope|say no|don'?t|do not)\b[\s:,.!-]*/i.exec(said);
  if (no) {
    const reason = said.slice(no[0].length).trim();
    return { ok: true, value: reason ? { approved: false, reason } : { approved: false } };
  }
  if (/^(?:yes|approve|approved|ok|okay|go|go ahead)[.!]?$/i.test(said)) {
    return { ok: true, value: { approved: true, edits: {} } };
  }
  const values: Record<string, string> = {};
  for (const line of said.split("\n")) {
    if (line.trim() === "") continue;
    const colon = line.indexOf(":");
    const typed = colon > 0 ? line.slice(0, colon) : "";
    const setting = typed ? ask.settings.find((one) => sameName(typed, one)) : undefined;
    if (!setting) {
      const may = ask.settings.filter((one) => one.mayChange).map((one) => one.label);
      return {
        ok: false,
        problem: may.length
          ? `I couldn't read that. Reply "No" and why, or a setting and its new value, like "${may[0]}: …". You can change ${orList(may)}.`
          : `I couldn't read that. Reply "No" and why, or "Yes" to approve.`,
      };
    }
    if (!setting.mayChange) {
      return { ok: false, problem: `${setting.label} is set on the step and can't be changed.` };
    }
    values[setting.name] = line.slice(colon + 1);
  }
  const edits = editsFrom(ask, values);
  return edits.ok ? { ok: true, value: { approved: true, edits: edits.value } } : edits;
}

/** Ids of the fields a chat app's form has on a tool ask: one per setting, and why not. */
export const FORM_SETTING = "takewon_tool_setting:";
export const FORM_REASON = "takewon_tool_reason";

/** What the person left in a tool ask's form fields, keyed by those ids. */
export function formAnswer(inputs: Record<string, string> | undefined): {
  values: Record<string, string>;
  reason?: string;
} {
  const values: Record<string, string> = {};
  let reason: string | undefined;
  for (const [id, typed] of Object.entries(inputs ?? {})) {
    if (id === FORM_REASON) reason = typed.trim() || undefined;
    else if (id.startsWith(FORM_SETTING)) values[id.slice(FORM_SETTING.length)] = typed;
  }
  return reason ? { values, reason } : { values };
}
