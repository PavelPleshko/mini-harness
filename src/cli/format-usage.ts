import type { Usage } from '../model/types.ts';

export function formatUsage(usage: Usage, contextWindow: number): string {
  const reused = usage.cache_read_input_tokens ?? 0;
  const newlyCached = usage.cache_creation_input_tokens ?? 0;
  const used = usage.input_tokens + reused + newlyCached + usage.output_tokens;
  const percent = Math.round((used / contextWindow) * 100);
  return `context: ${count(used)} of ${count(contextWindow)} tokens (${percent}%), ${count(reused)} reused from cache`;
}

function count(value: number): string {
  return value.toLocaleString('en-US');
}
