import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatUsage } from '../../src/cli/format-usage.ts';

test('counts cached and written tokens too', () => {
  const usage = { input_tokens: 106, cache_read_input_tokens: 2059, output_tokens: 97 };
  assert.equal(formatUsage(usage, 32_768), 'context: 2,262 of 32,768 tokens (7%), 2,059 reused from cache');
});

test('works for a provider that reports no cache', () => {
  assert.equal(
    formatUsage({ input_tokens: 40, output_tokens: 10 }, 100),
    'context: 50 of 100 tokens (50%), 0 reused from cache',
  );
});
