import type { PermissionPolicy, Session } from '@mastra/core/agent-controller';
import { FIRECRAWL_TOOLS } from '../lib/firecrawl';
import {
  AUTO_ALLOWED_TOOLS,
  BROWSER_ACTION_TOOLS,
  BROWSER_AUTO_ALLOWED_TOOLS,
} from '../lib/tool-categories';
import { parseTry } from '../lib/try-it';
import { START_THREAD_TOOL } from '../lib/work-thread-info';
import {
  LIST_THREADS_TOOL,
  MESSAGE_THREAD_TOOL,
  READ_THREAD_TOOL,
  SUGGEST_THREADS_TOOL,
} from '../lib/work-thread-steering';
import { teamBriefFor } from './team-brief';
import { TAKEWON_READ_TOOLS } from './tools';

/**
 * The team's tool settings from the Agent page's Tools tab (automation-core
 * agent-tool-settings.ts), turned into Mastra permission rules on the Session before each
 * turn. Each tool id there names a group of the agent's real tools:
 *
 * - `tools` follow the setting: `allow` runs them with no card, `ask` shows one, `off`
 *   denies them, which also hides them from the model.
 * - `companions` only look (searching Knowledge, a browser screenshot). They run with no
 *   card as usual, and are denied only when the group is off.
 *
 * Mastra checks a per-tool rule before any grant, so `ask` is written as a rule only for
 * tools that would otherwise run unasked. For the rest, `ask` leaves no rule, so an
 * "Always allow" on a card in the chat still works.
 */
export type ToolSetting = 'allow' | 'ask' | 'off';

type Group = { tools: readonly string[]; companions?: readonly string[] };

export const TOOL_GROUPS: Record<string, Group> = {
  build: {
    tools: [
      'change_automation',
      'create_automation',
      'set_up_follow_on',
      'set_up_workflow',
      'save_team_step',
    ],
  },
  try: { tools: ['try_automation', 'try_team_step', 'run_on_library_file'] },
  switch: { tools: ['switch_automation', 'switch_workflow'] },
  read: { tools: TAKEWON_READ_TOOLS },
  files: { tools: ['make_folder', 'move_files', 'rename_file'] },
  search: { tools: FIRECRAWL_TOOLS },
  browser: {
    tools: ['browser_goto', ...BROWSER_ACTION_TOOLS],
    companions: BROWSER_AUTO_ALLOWED_TOOLS,
  },
  knowledge: {
    tools: ['knowledge_page', 'knowledge_note', 'knowledge_pin'],
    companions: ['knowledge_search', 'knowledge_read', 'knowledge_list'],
  },
  helpers: { tools: ['subagent'] },
  pictures: { tools: ['generateImage'] },
  threads: {
    tools: [START_THREAD_TOOL, SUGGEST_THREADS_TOOL, MESSAGE_THREAD_TOOL],
    companions: [LIST_THREADS_TOOL, READ_THREAD_TOOL],
  },
};

const RUNS_UNASKED = new Set<string>(AUTO_ALLOWED_TOOLS);

/** How a tool behaves with no rule: run with no card, or ask. */
function baseOf(tool: string): PermissionPolicy {
  return RUNS_UNASKED.has(tool) ? 'allow' : 'ask';
}

/**
 * The rule each tool should have for these settings: a policy, or undefined for no rule.
 * Groups the server does not know, and settings it does not know, are left out.
 */
export function rulesFor(
  settings: Record<string, string>,
): Map<string, PermissionPolicy | undefined> {
  const rules = new Map<string, PermissionPolicy | undefined>();
  for (const [id, group] of Object.entries(TOOL_GROUPS)) {
    const setting = settings[id];
    if (setting !== 'allow' && setting !== 'ask' && setting !== 'off') continue;
    for (const tool of group.tools) {
      if (setting === 'off') rules.set(tool, 'deny');
      else if (setting === 'allow') rules.set(tool, 'allow');
      else rules.set(tool, baseOf(tool) === 'allow' ? 'ask' : undefined);
    }
    for (const tool of group.companions ?? []) {
      rules.set(tool, setting === 'off' ? 'deny' : undefined);
    }
  }
  return rules;
}

/**
 * Writes the rules on the Session's current thread. Only changed rules are written. A
 * rule no longer wanted is put back to how the tool behaves with none (Mastra keeps no
 * way to remove one).
 */
export async function applyToolSettings(
  session: Pick<Session, 'permissions'>,
  settings: Record<string, string>,
): Promise<void> {
  const current = session.permissions.getRules().tools;
  for (const [tool, wanted] of rulesFor(settings)) {
    const has = current[tool];
    if (wanted !== undefined) {
      if (has !== wanted) await session.permissions.setForTool({ toolName: tool, policy: wanted });
    } else if (has !== undefined && has !== baseOf(tool)) {
      await session.permissions.setForTool({ toolName: tool, policy: baseOf(tool) });
    }
  }
}

/** The team's tool settings for the person whose turn it is, or null when unknown. */
export async function teamToolSettingsFor(
  userId: string | undefined,
  trying?: unknown,
): Promise<Record<string, string> | null> {
  const brief = await teamBriefFor(userId, parseTry(trying));
  return brief?.tools ?? null;
}
