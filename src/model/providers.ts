export const Provider = {
  OLLAMA: 'ollama',
  OPENROUTER: 'openrouter',
} as const;
export type Provider = (typeof Provider)[keyof typeof Provider];

export type ProviderConfig = {
  name: Provider;
  url: string;
  model: string;
  contextWindow: number;
  apiKeyName: string | null;
  hint: string;
};

const CONFIGS: Record<Provider, ProviderConfig> = {
  [Provider.OLLAMA]: {
    name: Provider.OLLAMA,
    url: 'http://localhost:11434/v1/messages',
    model: 'qwen3.5:9b',
    contextWindow: 32_768,
    apiKeyName: null,
    hint: 'Is it running? Start it with "ollama serve".',
  },
  [Provider.OPENROUTER]: {
    name: Provider.OPENROUTER,
    url: 'https://openrouter.ai/api/v1/messages',
    model: 'recursive/flint-v1.1:free',
    contextWindow: 262_144,
    apiKeyName: 'OPENROUTER_API_KEY',
    hint: 'Check your internet connection.',
  },
};

export function getProviderConfig(name: string = Provider.OLLAMA): ProviderConfig {
  if (!isProvider(name)) {
    throw new Error(`Unknown provider "${name}". Use one of: ${Object.values(Provider).join(', ')}`);
  }
  return CONFIGS[name];
}

function isProvider(name: string): name is Provider {
  return Object.values<string>(Provider).includes(name);
}
