import type { Message, Usage } from './types.ts';

const CHARACTERS_PER_TOKEN = 4;

export function totalTokens(usage: Usage): number {
  const cached = (usage.cache_read_input_tokens ?? 0) + (usage.cache_creation_input_tokens ?? 0);
  return usage.input_tokens + cached + usage.output_tokens;
}

export function estimateTokens(messages: readonly Message[]): number {
  if (messages.length === 0) return 0;
  return Math.ceil(JSON.stringify(messages).length / CHARACTERS_PER_TOKEN);
}
