/**
 * Which provider a model id is called through. Pure (no env) so env.ts can use it.
 *
 * Mastra's model router takes `provider/model` ids and reads each provider's key from the
 * environment (mastra.ai/models). A self-hosted copy may hold only a gateway key, while
 * the dashboard's model picks and the defaults name `anthropic/…` and `openai/…` models.
 * `throughGateway` sends those through the gateway when the server has no key for the
 * model's own provider.
 */

export type ProviderKeys = Readonly<Record<string, unknown>>;

type Gateway = {
  id: string;
  name: string;
  /** Every setting the gateway needs. */
  keys: readonly string[];
  /** The gateway's id for an Anthropic model (`claude-sonnet-5-5`). */
  anthropic: (model: string) => string;
  /** The gateway's id for an OpenAI model, when it serves them. */
  openai?: (model: string) => string;
};

/** `claude-sonnet-5-5` as gateways that write the version with a dot: `claude-sonnet-5.5`. */
const dotted = (model: string) => model.replace(/-(\d+)-(\d+)$/, "-$1.$2");

/**
 * The gateways Mastra has built in (mastra.ai/models/gateways), in the order a server with
 * several keys tries them. Model ids follow each gateway's page there.
 */
export const GATEWAYS: readonly Gateway[] = [
  {
    id: "openrouter",
    name: "OpenRouter",
    keys: ["OPENROUTER_API_KEY"],
    anthropic: (m) => `openrouter/anthropic/${dotted(m)}`,
    openai: (m) => `openrouter/openai/${m}`,
  },
  {
    id: "vercel",
    name: "Vercel AI Gateway",
    keys: ["AI_GATEWAY_API_KEY"],
    anthropic: (m) => `vercel/anthropic/${dotted(m)}`,
    openai: (m) => `vercel/openai/${m}`,
  },
  {
    id: "mastra",
    name: "Mastra Gateway",
    keys: ["MASTRA_GATEWAY_API_KEY"],
    anthropic: (m) => `mastra/anthropic/${dotted(m)}`,
    openai: (m) => `mastra/openai/${m}`,
  },
  {
    id: "requesty",
    name: "Requesty",
    keys: ["REQUESTY_API_KEY"],
    anthropic: (m) => `requesty/${m}`,
    openai: (m) => `requesty/${m}`,
  },
  {
    id: "merge-gateway",
    name: "Merge Gateway",
    keys: ["MERGE_GATEWAY_API_KEY"],
    anthropic: (m) => `merge-gateway/anthropic/${m}`,
    openai: (m) => `merge-gateway/openai/${m}`,
  },
  {
    id: "netlify",
    name: "Netlify AI Gateway",
    keys: ["NETLIFY_TOKEN", "NETLIFY_SITE_ID"],
    anthropic: (m) => `netlify/anthropic/${m}`,
    openai: (m) => `netlify/openai/${m}`,
  },
  {
    id: "neon",
    name: "Neon AI Gateway",
    keys: ["NEON_AI_GATEWAY_TOKEN"],
    anthropic: (m) => `neon/${m}`,
  },
];

/** Every gateway setting, for env.ts and the docs. */
export const GATEWAY_KEYS = GATEWAYS.flatMap((gateway) => gateway.keys);

/** The direct key for each provider a gateway can stand in for. */
const DIRECT = { anthropic: "ANTHROPIC_API_KEY", openai: "OPENAI_API_KEY" } as const;

const isSet = (value: unknown) => typeof value === "string" && value.trim() !== "";

/** `modelId` as the server can call it: through a gateway when it has no direct key. */
export function throughGateway(modelId: string, keys: ProviderKeys): string {
  const slash = modelId.indexOf("/");
  if (slash < 0) return modelId;
  const provider = modelId.slice(0, slash);
  if (provider !== "anthropic" && provider !== "openai") return modelId;
  if (isSet(keys[DIRECT[provider]])) return modelId;
  const model = modelId.slice(slash + 1);
  for (const gateway of GATEWAYS) {
    const to = gateway[provider];
    if (to && gateway.keys.every((key) => isSet(keys[key]))) return to(model);
  }
  return modelId;
}

/** A cheap model from the same provider as `modelId`, for titles, notes and simple turns. */
export function cheapModelFor(modelId: string): string {
  if (modelId.startsWith("anthropic/")) return "anthropic/claude-haiku-5-5";
  if (modelId.startsWith("openai/")) return "openai/gpt-4.1-nano";
  for (const gateway of GATEWAYS) {
    if (modelId.startsWith(`${gateway.anthropic("")}claude-`)) {
      return gateway.anthropic("claude-haiku-5-5");
    }
    if (gateway.openai && modelId.startsWith(`${gateway.openai("")}gpt-`)) {
      return gateway.openai("gpt-4.1-nano");
    }
  }
  // Another provider (or AIMock): the chat model itself, which certainly has a key.
  return modelId;
}
