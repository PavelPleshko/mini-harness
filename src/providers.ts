// Where each model lives and how to reach it. Every provider here accepts the
// Anthropic Messages format, so these settings are the only difference.

// Works like an enum. Node only removes types and cannot run TypeScript's own `enum`,
// which needs generated code, so we use a constant object plus a type of the same name.
export const Provider = {
  OLLAMA: 'ollama',
  OPENROUTER: 'openrouter',
} as const;
export type Provider = (typeof Provider)[keyof typeof Provider];

export type ProviderConfig = {
  name: Provider;
  url: string;
  model: string;
  apiKeyName: string | null; // null when no key is needed
  hint: string;
};

// Record<Provider, ...> makes a missing provider a type error.
const CONFIGS: Record<Provider, ProviderConfig> = {
  [Provider.OLLAMA]: {
    name: Provider.OLLAMA,
    url: 'http://localhost:11434/v1/messages',
    model: 'qwen3.5:9b',
    apiKeyName: null,
    hint: 'Is it running? Start it with "ollama serve".',
  },
  [Provider.OPENROUTER]: {
    name: Provider.OPENROUTER,
    url: 'https://openrouter.ai/api/v1/messages',
    model: 'recursive/flint-v1.1:free',
    apiKeyName: 'OPENROUTER_API_KEY',
    hint: 'Check your internet connection.',
  },
};

// The name comes from an environment variable, so it can be any string.
export function getProviderConfig(name: string = Provider.OLLAMA): ProviderConfig {
  if (!isProvider(name)) {
    throw new Error(`Unknown provider "${name}". Use one of: ${Object.values(Provider).join(', ')}`);
  }
  return CONFIGS[name];
}

function isProvider(name: string): name is Provider {
  return Object.values<string>(Provider).includes(name);
}
