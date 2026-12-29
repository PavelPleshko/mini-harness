import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defineTool } from '../../src/tools/define-tool.ts';

const context = { project: '/project' };
const params = {
  word: { type: 'string', description: 'What to say' },
  times: { type: 'number', description: 'How often' },
} as const;

const repeat = defineTool({
  name: 'repeat',
  description: 'Repeats a word',
  params,
  run: async ({ word, times }) => word.repeat(times),
});

test('builds the schema from the params', () => {
  assert.deepEqual(repeat.input_schema, {
    type: 'object',
    properties: params,
    required: ['word', 'times'],
  });
});

test('runs with valid input', async () => {
  assert.equal(await repeat.run({ word: 'ha', times: 3 }, context), 'hahaha');
});

test('rejects missing or wrong input before running', async () => {
  await assert.rejects(repeat.run({ word: 'ha' }, context), /"times" must be a number/);
  await assert.rejects(repeat.run({ word: 5, times: 1 }, context), /"word" must be a string/);
  await assert.rejects(repeat.run(null, context), /"word" must be a string/);
});

test('needs no approval unless the config says so', () => {
  assert.equal(repeat.needsApproval, false);
});
