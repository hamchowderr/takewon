import type { RequestContext } from '@mastra/core/request-context';
import { createSkill } from '@mastra/core/skills';
import path from 'node:path';
import { TURN_USER_KEY } from '../lib/turn-context';
import { teamSkillsFor } from './team-brief';

/**
 * The chat agent's skills for one turn: Takewon's own (lib/agent-skills.ts) and the ones
 * the person's team published in Settings → Agent → Instructions And Skills, as Mastra
 * inline skills. Like the built-in ones, a team skill costs only its name and description
 * on a turn until the agent loads it.
 *
 * A team skill named like a built-in one is left out, so a team cannot replace Takewon's
 * own know-how. A skill that fails Mastra's own checks is left out too, and never stops
 * the turn.
 */
export async function chatSkillsFor(
  builtIn: string[],
  requestContext: Pick<RequestContext, 'get'> | undefined,
) {
  const userId = requestContext?.get(TURN_USER_KEY);
  let team: Awaited<ReturnType<typeof teamSkillsFor>> = [];
  try {
    team = await teamSkillsFor(typeof userId === 'string' ? userId : undefined);
  } catch {
    team = [];
  }
  const taken = new Set(builtIn.map((dir) => path.basename(dir)));
  const own = team.flatMap((skill) => {
    if (taken.has(skill.name)) return [];
    try {
      return [
        createSkill({
          name: skill.name,
          description: skill.description,
          instructions: skill.instructions,
          metadata: { source: 'team' },
        }),
      ];
    } catch {
      return [];
    }
  });
  return [...builtIn, ...own];
}
