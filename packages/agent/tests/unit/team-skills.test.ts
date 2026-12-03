import { RequestContext } from '@mastra/core/request-context';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const teamSkills = vi.hoisted(() => ({ value: [] as unknown[], fail: false }));
vi.mock('../../src/mastra/takewon/team-brief', () => ({
  teamSkillsFor: async (userId: string | undefined) => {
    if (teamSkills.fail) throw new Error('down');
    return userId ? teamSkills.value : [];
  },
}));

const { chatSkillsFor } = await import('../../src/mastra/takewon/team-skills');
const { TURN_USER_KEY } = await import('../../src/mastra/lib/turn-context');

// The skills a turn gets: Takewon's own, plus the ones the person's team published.

const BUILT_IN = ['/app/skills/ffmpeg-video-edits', '/app/skills/team-ffmpeg-steps'];
const hooks = {
  name: 'hook-ideas',
  description: 'Use when someone asks for hooks.',
  instructions: 'Write three hooks under eight words.',
};

function turnOf(userId?: string) {
  const requestContext = new RequestContext();
  if (userId) requestContext.set(TURN_USER_KEY, userId);
  return requestContext;
}

beforeEach(() => {
  teamSkills.value = [];
  teamSkills.fail = false;
});

describe("a turn's skills", () => {
  it("adds the team's published skills after Takewon's own", async () => {
    teamSkills.value = [hooks];
    const skills = await chatSkillsFor(BUILT_IN, turnOf('person~team'));
    expect(skills.slice(0, 2)).toEqual(BUILT_IN);
    expect(skills[2]).toMatchObject({
      name: 'hook-ideas',
      description: 'Use when someone asks for hooks.',
      instructions: 'Write three hooks under eight words.',
    });
  });

  it('never lets a team skill take the place of a built-in one', async () => {
    teamSkills.value = [{ ...hooks, name: 'team-ffmpeg-steps' }];
    expect(await chatSkillsFor(BUILT_IN, turnOf('person~team'))).toEqual(BUILT_IN);
  });

  it('keeps only the built-in ones without a person, or when the team cannot be read', async () => {
    teamSkills.value = [hooks];
    expect(await chatSkillsFor(BUILT_IN, turnOf())).toEqual(BUILT_IN);
    teamSkills.fail = true;
    expect(await chatSkillsFor(BUILT_IN, turnOf('person~team'))).toEqual(BUILT_IN);
  });

  it("brings a skill's pages and whether people can ask for it by name", async () => {
    teamSkills.value = [
      { ...hooks, invocable: true, references: [{ path: 'style.md', content: '# Style' }] },
    ];
    const [, , skill] = await chatSkillsFor(BUILT_IN, turnOf('person~team'));
    expect(skill).toMatchObject({ __referenceContents: { 'style.md': '# Style' } });
    expect((skill as { metadata?: Record<string, unknown> })).toBeTruthy();
  });

  it('leaves out a skill Mastra refuses', async () => {
    teamSkills.value = [{ ...hooks, name: '' }, hooks];
    const skills = await chatSkillsFor(BUILT_IN, turnOf('person~team'));
    expect(skills).toHaveLength(3);
  });
});

describe('the chat agent', () => {
  it("lists a team's skill beside Takewon's own", async () => {
    teamSkills.value = [hooks];
    const { createChatAgent } = await import('../../src/mastra/agents/chat');
    const agent = createChatAgent();
    const skills = await agent.listSkills({ requestContext: turnOf('person~team') });
    const names = (Array.isArray(skills) ? skills : Object.values(skills ?? {})).map(
      (skill) => (skill as { name: string }).name,
    );
    expect(names).toContain('hook-ideas');
    expect(names).toContain('team-ffmpeg-steps');
  });
});
