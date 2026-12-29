// Where each model lives and how to reach it. Every provider here accepts the
// Anthropic Messages format, so these settings are the only difference.

// JavaScript has no enum keyword. A frozen object gives us named, fixed values.
export const Provider = Object.freeze({
  OLLAMA: 'ollama',
  OPENROUTER: 'openrouter',
});

const CONFIGS = {
  [Provider.OLLAMA]: {
    name: Provider.OLLAMA,
    url: 'http://localhost:11434/v1/messages',
    model: 'qwen3.5:9b',
    apiKeyName: null, // runs on this machine, so no key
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

export function getProviderConfig(name = Provider.OLLAMA) {
  const config = CONFIGS[name];
  if (!config) {
    throw new Error(`Unknown provider "${name}". Use one of: ${Object.values(Provider).join(', ')}`);
  }
  return config;
}
