import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Approval } from '../../src/permissions/permissions.ts';
import { defineTool } from '../../src/tools/define-tool.ts';

const context = { project: '/project' };

const repeat = defineTool({
  name: 'repeat',
  description: 'Repeats a word',
  params: {
    word: { type: 'string', description: 'What to say' },
    times: { type: 'integer', description: 'How often' },
    end: { type: 'string', description: 'What to say last', optional: true },
  },
  approval: Approval.NOT_NEEDED,
  run: async ({ word, times, end = '.' }) => word.repeat(times) + end,
});

test('builds the schema from the params', () => {
  const schema = repeat.input_schema;

  assert.deepEqual(schema, {
    type: 'object',
    properties: {
      word: { type: 'string', description: 'What to say' },
      times: { type: 'integer', description: 'How often' },
      end: { type: 'string', description: 'What to say last' },
    },
    required: ['word', 'times'],
  });
});

test('runs with valid input', async () => {
  const result = await repeat.run({ word: 'ha', times: 3, end: '!' }, context);

  assert.equal(result, 'hahaha!');
});

for (const [name, input] of [
  ['left out', { word: 'ha', times: 1 }],
  ['null', { word: 'ha', times: 1, end: null }],
] as const) {
  test(`an optional param may be ${name}`, async () => {
    const result = await repeat.run(input, context);

    assert.equal(result, 'ha.');
  });
}

test('accepts a whole number that the model sent as text', async () => {
  const result = await repeat.run({ word: 'ha', times: '2' }, context);

  assert.equal(result, 'haha.');
});

for (const [name, input, message] of [
  ['a missing number', { word: 'ha' }, /"times" must be a whole number/],
  ['half a number', { word: 'ha', times: 1.5 }, /"times" must be a whole number/],
  ['other text for a number', { word: 'ha', times: 'two' }, /"times" must be a whole number/],
  ['empty text for a number', { word: 'ha', times: '' }, /"times" must be a whole number/],
  ['a number for text', { word: 5, times: 1 }, /"word" must be a string/],
  ['a wrong optional param', { word: 'ha', times: 1, end: 5 }, /"end" must be a string/],
  ['no input at all', null, /"word" must be a string/],
] as const) {
  test(`rejects ${name}`, async () => {
    const running = repeat.run(input, context);

    await assert.rejects(running, message);
  });
}
