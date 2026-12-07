/**
 * The tools a team's agent has, as the Agent page's Tools tab lists them, and what each
 * may be set to. A team picks one setting per tool:
 *
 * - `allow`: the agent uses it without asking.
 * - `ask`: it shows a card in the chat and waits for someone on the team.
 * - `off`: the agent cannot use it.
 *
 * The agent server maps each id to its real tools (packages/agent takewon/tool-settings.ts)
 * and applies the setting as Mastra permission rules. A team that never changed a tool
 * gets its `usual` setting, which is how the agent behaves out of the box.
 */
export type ToolSetting = "allow" | "ask" | "off";

export const TOOL_SETTINGS: readonly ToolSetting[] = ["allow", "ask", "off"];

export interface AgentToolInfo {
  id: string;
  /** The setting a team gets until it picks one. */
  usual: ToolSetting;
  /** The settings a team may pick for it. */
  choices: readonly ToolSetting[];
}

const ALL = TOOL_SETTINGS;

export const AGENT_TOOL_INFO: readonly AgentToolInfo[] = [
  { id: "build", usual: "ask", choices: ALL },
  { id: "try", usual: "ask", choices: ALL },
  // Switching an automation on starts work nobody watches, so it always asks.
  { id: "switch", usual: "ask", choices: ["ask", "off"] },
  // The agent cannot build or answer anything without looking, so reading is never off.
  { id: "read", usual: "allow", choices: ["allow", "ask"] },
  { id: "files", usual: "ask", choices: ALL },
  { id: "search", usual: "allow", choices: ALL },
  { id: "browser", usual: "ask", choices: ALL },
  { id: "knowledge", usual: "ask", choices: ALL },
  { id: "helpers", usual: "ask", choices: ALL },
  { id: "pictures", usual: "ask", choices: ALL },
  { id: "threads", usual: "allow", choices: ALL },
];

export type ToolSettings = Record<string, ToolSetting>;

export function agentToolInfo(id: string): AgentToolInfo | undefined {
  return AGENT_TOOL_INFO.find((tool) => tool.id === id);
}

/** Why `setting` cannot be saved for tool `id`, or null when it can. */
export function toolSettingProblem(id: string, setting: string): string | null {
  const tool = agentToolInfo(id);
  if (!tool) return `There is no agent tool called "${id}".`;
  if (!tool.choices.includes(setting as ToolSetting)) {
    return `"${setting}" is not a setting this tool can have.`;
  }
  return null;
}

/**
 * Every tool's setting for a team: what it saved, else the usual one. Saved entries for a
 * tool that no longer exists, or a setting it can no longer have, are left out.
 */
export function toolSettingsOf(saved: ToolSettings | undefined | null): ToolSettings {
  return Object.fromEntries(
    AGENT_TOOL_INFO.map((tool) => {
      const picked = saved?.[tool.id];
      const setting = picked && tool.choices.includes(picked) ? picked : tool.usual;
      return [tool.id, setting];
    }),
  );
}
