import { InMemoryStore } from '@mastra/core/storage';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createChatAgentController } from '../../src/mastra/lib/agent-controller';
import { applyToolSettings, rulesFor, TOOL_GROUPS } from '../../src/mastra/takewon/tool-settings';

// A team's Tools tab settings become Mastra permission rules on the Session, and the
// controller's own approval resolution then allows, asks or denies each tool.

type Controller = ReturnType<typeof createChatAgentController>;
let controller: Controller;

beforeAll(async () => {
  controller = createChatAgentController({ storage: new InMemoryStore(), browser: null });
  await controller.init();
});
afterAll(async () => {
  await controller.destroy();
});

async function sessionWithThread(id: string) {
  const session = await controller.createSession({ id, resourceId: id });
  await session.thread.create({ title: id });
  return session;
}

describe('team tool settings', () => {
  // The ids the Agent page lists (automation-core agent-tool-settings.ts AGENT_TOOL_INFO).
  it('names a group for every tool the Agent page lists', () => {
    expect(Object.keys(TOOL_GROUPS).sort()).toEqual([
      'browser',
      'build',
      'files',
      'helpers',
      'knowledge',
      'pictures',
      'read',
      'search',
      'switch',
      'threads',
      'try',
    ]);
  });

  it('off denies a group and its look-only companions', async () => {
    const session = await sessionWithThread('u-tools-off');
    await applyToolSettings(session, { pictures: 'off', knowledge: 'off' });
    expect(session.resolveToolApproval('generateImage')).toBe('deny');
    expect(session.resolveToolApproval('knowledge_page')).toBe('deny');
    expect(session.resolveToolApproval('knowledge_search')).toBe('deny');
  });

  it('allow runs a tool that normally asks with no card', async () => {
    const session = await sessionWithThread('u-tools-allow');
    expect(session.resolveToolApproval('create_automation')).toBe('ask');
    await applyToolSettings(session, { build: 'allow' });
    expect(session.resolveToolApproval('create_automation')).toBe('allow');
  });

  it('ask makes a tool that normally runs unasked ask first', async () => {
    const session = await sessionWithThread('u-tools-ask');
    session.grantTool('firecrawl_search');
    expect(session.resolveToolApproval('firecrawl_search')).toBe('allow');
    await applyToolSettings(session, { search: 'ask' });
    expect(session.resolveToolApproval('firecrawl_search')).toBe('ask');
  });

  it('ask on a tool that asks anyway leaves no rule, so Always allow in the chat still works', async () => {
    expect(rulesFor({ files: 'ask' }).get('move_files')).toBeUndefined();
    const session = await sessionWithThread('u-tools-grant');
    await applyToolSettings(session, { files: 'ask' });
    session.grantTool('move_files');
    expect(session.resolveToolApproval('move_files')).toBe('allow');
  });

  it('switching back puts a tool to how it behaves with no rule', async () => {
    const session = await sessionWithThread('u-tools-back');
    await applyToolSettings(session, { knowledge: 'off', files: 'allow' });
    await applyToolSettings(session, { knowledge: 'ask', files: 'ask' });
    session.grantTool('knowledge_search');
    expect(session.resolveToolApproval('knowledge_search')).toBe('allow');
    expect(session.resolveToolApproval('move_files')).toBe('ask');
  });

  it('ignores groups and settings it does not know', () => {
    expect(rulesFor({ nothing: 'off', build: 'sometimes' }).size).toBe(0);
  });
});
