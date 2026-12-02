import { afterEach, describe, expect, it, vi } from 'vitest';
import { cheapModelFor, openRouterId, throughGateway } from '../../src/lib/model-provider';

/** Which provider a model is called through (lib/model-provider.ts). */

describe('throughGateway', () => {
  const onlyOpenRouter = { OPENROUTER_API_KEY: 'sk-or-x' };

  it('sends Anthropic and OpenAI models through OpenRouter when that is the only key', () => {
    expect(throughGateway('anthropic/claude-sonnet-5-5', onlyOpenRouter)).toBe(
      'openrouter/anthropic/claude-sonnet-5.5',
    );
    expect(throughGateway('anthropic/claude-haiku-4-5', onlyOpenRouter)).toBe(
      'openrouter/anthropic/claude-haiku-4.5',
    );
    expect(throughGateway('openai/gpt-4.1-mini', onlyOpenRouter)).toBe(
      'openrouter/openai/gpt-4.1-mini',
    );
  });

  it("keeps a model on its own provider when the server has that provider's key", () => {
    const both = { ...onlyOpenRouter, ANTHROPIC_API_KEY: 'sk-ant-x' };
    expect(throughGateway('anthropic/claude-sonnet-5-5', both)).toBe('anthropic/claude-sonnet-5-5');
    expect(throughGateway('openai/gpt-4.1-mini', { ...onlyOpenRouter, OPENAI_API_KEY: 'sk-x' })).toBe(
      'openai/gpt-4.1-mini',
    );
  });

  it('leaves everything alone without an OpenRouter key, and other providers always', () => {
    expect(throughGateway('anthropic/claude-sonnet-5-5', {})).toBe('anthropic/claude-sonnet-5-5');
    expect(throughGateway('google/gemini-3.8-flash', onlyOpenRouter)).toBe('google/gemini-3.8-flash');
    expect(throughGateway('openrouter/moonshotai/kimi-k3', onlyOpenRouter)).toBe(
      'openrouter/moonshotai/kimi-k3',
    );
    expect(throughGateway('chatgpt/gpt-5.5', onlyOpenRouter)).toBe('chatgpt/gpt-5.5');
  });

  it('names ids OpenRouter lists', () => {
    expect(openRouterId('anthropic', 'claude-opus-5-5')).toBe('openrouter/anthropic/claude-opus-5.5');
    expect(openRouterId('openai', 'gpt-4.1-nano')).toBe('openrouter/openai/gpt-4.1-nano');
  });
});

describe('cheapModelFor on OpenRouter', () => {
  it('picks the small model of the same provider through OpenRouter', () => {
    expect(cheapModelFor('openrouter/anthropic/claude-sonnet-5.5')).toBe(
      'openrouter/anthropic/claude-haiku-5.5',
    );
    expect(cheapModelFor('openrouter/openai/gpt-5.5')).toBe('openrouter/openai/gpt-4.1-nano');
    expect(cheapModelFor('openrouter/moonshotai/kimi-k3')).toBe('openrouter/moonshotai/kimi-k3');
  });
});

describe('env on an OpenRouter key alone', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  async function loadEnv(vars: Record<string, string>) {
    for (const [name, value] of Object.entries(vars)) vi.stubEnv(name, value);
    vi.resetModules();
    return (await import('../../src/lib/env')).env;
  }

  it('reaches the default Anthropic models through OpenRouter', async () => {
    const env = await loadEnv({
      ANTHROPIC_API_KEY: '',
      OPENAI_API_KEY: '',
      OPENROUTER_API_KEY: 'sk-or-x',
      CHAT_MODEL: 'anthropic/claude-sonnet-5-5',
    });
    expect(env.CHAT_MODEL).toBe('openrouter/anthropic/claude-sonnet-5.5');
    expect(env.SIMPLE_CHAT_MODEL).toBe('openrouter/anthropic/claude-haiku-5.5');
  });

  it("follows CHAT_MODEL's provider for simple turns, and keeps an empty one off", async () => {
    const openai = await loadEnv({ CHAT_MODEL: 'openai/gpt-4.1-mini' });
    expect(openai.SIMPLE_CHAT_MODEL).toBe('openai/gpt-4.1-nano');
    vi.unstubAllEnvs();
    const off = await loadEnv({ SIMPLE_CHAT_MODEL: '' });
    expect(off.SIMPLE_CHAT_MODEL).toBe('');
  });
});
