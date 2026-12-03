import { isPlanModel } from '../takewon/chatgpt-plan';

// Models a turn may run on: the composer's pick, or a team's (Settings → Agent in the
// dashboard, AGENT_MODELS in automation-core). Keep in sync with web `MODELS` in
// components/chat/composer.tsx. An id not listed here falls back to the agent's own
// `model: env.CHAT_MODEL` rather than erroring.
//
// Models on a team's ChatGPT plan (`chatgpt/<model>`, takewon/chatgpt-plan.ts) are allowed
// too: which ones a plan offers is OpenAI's to say, and the dashboard lets a team pick only
// those (and none on the hosted edition). Without a plan token the turn runs on CHAT_MODEL.
class ModelAllowlist extends Set<string> {
  override has(modelId: string): boolean {
    return super.has(modelId) || isPlanModel(modelId);
  }
}

export const MODEL_ALLOWLIST: ReadonlySet<string> = new ModelAllowlist([
  'anthropic/claude-sonnet-5-5',
  'anthropic/claude-opus-5-5',
  'anthropic/claude-haiku-5-5',
  'anthropic/claude-sonnet-4-6',
  'anthropic/claude-opus-4-8',
  'anthropic/claude-haiku-4-5',
  'openai/gpt-4.1-mini',
  'openai/gpt-4o-mini',
  'openai/gpt-4.1-nano',
]);
