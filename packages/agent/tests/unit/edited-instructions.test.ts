import { Agent } from '@mastra/core/agent';
import { Mastra } from '@mastra/core/mastra';
import { RequestContext } from '@mastra/core/request-context';
import { InMemoryStore } from '@mastra/core/storage';
import { MastraEditor } from '@mastra/editor';
import { describe, expect, it } from 'vitest';
import { publishedInstructions } from '../../src/mastra/lib/edited-instructions';

// Instructions published in Studio's Editor reach an agent the AgentController holds
// directly, and a draft never does.

function setup(withEditor = true) {
  const agent = new Agent({
    id: 'chat',
    name: 'Takewon',
    instructions: async ({ requestContext, mastra }) =>
      (await publishedInstructions(mastra, 'chat', requestContext)) ?? 'From the code.',
    model: 'anthropic/claude-sonnet-5-5',
  });
  const mastra = new Mastra({
    agents: { chat: agent },
    storage: new InMemoryStore(),
    ...(withEditor ? { editor: new MastraEditor() } : {}),
  });
  return { mastra, agent: mastra.getAgent('chat') };
}

/** Publishes the newest saved version, as Studio's Publish does. */
async function publishLatest(mastra: Mastra) {
  const agents = await mastra.getStorage()!.getStore('agents');
  const { versions } = await agents!.listVersions({ agentId: 'chat' } as never);
  const newest = [...versions].sort((a, b) => b.versionNumber - a.versionNumber)[0]!;
  await mastra.getEditor()!.agent.update({
    id: 'chat',
    status: 'published',
    activeVersionId: newest.id,
  });
}

const ask = (agent: Agent) => agent.getInstructions({ requestContext: new RequestContext() });

describe('instructions published in Studio', () => {
  it('uses the code when nothing has been saved', async () => {
    const { agent } = setup();
    expect(await ask(agent)).toBe('From the code.');
  });

  it('uses the code without an editor', async () => {
    const { agent } = setup(false);
    expect(await ask(agent)).toBe('From the code.');
  });

  it('ignores a draft and uses a published version', async () => {
    const { mastra, agent } = setup();
    const editor = mastra.getEditor()!;
    await editor.agent.create({
      id: 'chat',
      name: 'Takewon',
      instructions: 'Edited in Studio.',
      model: { provider: 'anthropic', name: 'claude-sonnet-5-5' },
    });
    // Saved, not yet published.
    expect(await ask(agent)).toBe('From the code.');

    await publishLatest(mastra);
    expect(await ask(agent)).toBe('Edited in Studio.');

    // A newer draft leaves the published version in charge.
    await editor.agent.update({ id: 'chat', instructions: 'Still a draft.' });
    expect(await ask(agent)).toBe('Edited in Studio.');
  });

  it('resolves instruction blocks against the turn', async () => {
    const { mastra, agent } = setup();
    const editor = mastra.getEditor()!;
    await editor.agent.create({
      id: 'chat',
      name: 'Takewon',
      instructions: [{ type: 'text', content: 'Hello {{teamName}}.' }],
      model: { provider: 'anthropic', name: 'claude-sonnet-5-5' },
    });
    await publishLatest(mastra);
    const requestContext = new RequestContext();
    requestContext.set('teamName', 'Example Studio');
    expect(await agent.getInstructions({ requestContext })).toBe('Hello Example Studio.');
  });
});
