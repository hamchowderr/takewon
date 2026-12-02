/**
 * Which provider a model id is called through. Pure (no env) so env.ts can use it.
 *
 * Mastra's model router takes `provider/model` ids and reads `<PROVIDER>_API_KEY`
 * (mastra.ai/models). A self-hosted copy may hold only a gateway key, such as
 * OPENROUTER_API_KEY, while the dashboard's model picks and the defaults name
 * `anthropic/…` and `openai/…` models. `throughGateway` sends those through OpenRouter
 * when the server has no key for the model's own provider.
 */

export type ProviderKeys = {
  ANTHROPIC_API_KEY?: string;
  OPENAI_API_KEY?: string;
  OPENROUTER_API_KEY?: string;
};

/** Providers OpenRouter serves under their own name, with the server's key for each. */
const VIA_OPENROUTER = {
  anthropic: 'ANTHROPIC_API_KEY',
  openai: 'OPENAI_API_KEY',
} as const;

/**
 * The OpenRouter id for a provider's own model id. Anthropic ids write the version with a
 * dash (`claude-sonnet-5-5`), OpenRouter with a dot (`claude-sonnet-5.5`); OpenAI ids are
 * the same on both.
 */
export function openRouterId(provider: string, model: string): string {
  const name = provider === 'anthropic' ? model.replace(/-(\d+)-(\d+)$/, '-$1.$2') : model;
  return `openrouter/${provider}/${name}`;
}

/** `modelId` as the server can call it: through OpenRouter when that is the only key. */
export function throughGateway(modelId: string, keys: ProviderKeys): string {
  const slash = modelId.indexOf('/');
  if (slash < 0 || !keys.OPENROUTER_API_KEY) return modelId;
  const provider = modelId.slice(0, slash);
  if (!(provider in VIA_OPENROUTER)) return modelId;
  if (keys[VIA_OPENROUTER[provider as keyof typeof VIA_OPENROUTER]]) return modelId;
  return openRouterId(provider, modelId.slice(slash + 1));
}

/** A cheap model from the same provider as `modelId`, for titles, notes and simple turns. */
export function cheapModelFor(modelId: string): string {
  if (modelId.startsWith('anthropic/')) return 'anthropic/claude-haiku-5-5';
  if (modelId.startsWith('openai/')) return 'openai/gpt-4.1-nano';
  if (modelId.startsWith('openrouter/anthropic/')) return openRouterId('anthropic', 'claude-haiku-5-5');
  if (modelId.startsWith('openrouter/openai/')) return openRouterId('openai', 'gpt-4.1-nano');
  // Another provider (or AIMock): the chat model itself, which certainly has a key.
  return modelId;
}
