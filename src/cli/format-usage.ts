import { totalTokens } from '../model/tokens.ts';
import type { Usage } from '../model/types.ts';

export function formatUsage(usage: Usage, contextWindow: number): string {
  const reused = usage.cache_read_input_tokens ?? 0;
  const used = totalTokens(usage);
  const percent = Math.round((used / contextWindow) * 100);
  return `context: ${count(used)} of ${count(contextWindow)} tokens (${percent}%), ${count(reused)} reused from cache`;
}

function count(value: number): string {
  return value.toLocaleString('en-US');
}
