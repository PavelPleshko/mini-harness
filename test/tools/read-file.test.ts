import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readFile } from '../../src/tools/read-file.ts';

const AGENT_LIMIT = 20_000;

let project: string;
beforeEach(async () => {
  project = await mkdtemp(join(tmpdir(), 'mini-harness-'));
});

const write = (text: string, name = 'a.txt') => writeFile(join(project, name), text);
const read = (input: object = {}) => readFile.run({ path: 'a.txt', ...input }, { project });
const numbered = (count: number, line: (number: number) => string) =>
  Array.from({ length: count }, (_, index) => `${line(index + 1)}\n`).join('');

test('numbers the lines and keeps their spaces', async () => {
  await write('if (x) {\n  y();\n\n}\n');

  const result = await read();

  assert.equal(result, '1|if (x) {\n2|  y();\n3|\n4|}');
});

test('a file name may start with two dots', async () => {
  await write('fine', '..notes');

  const result = await read({ path: '..notes' });

  assert.equal(result, '1|fine');
});

test('reads a part with its real line numbers, and says how to go on', async () => {
  await write('a\nb\nc\nd\ne\n');

  const result = await read({ from_line: 2, line_count: 2 });

  assert.equal(result, '2|b\n3|c\n[Lines 2-3 of 5. To read on, use from_line 4]');
});

for (const [name, input] of [
  ['left out', { from_line: 2 }],
  ['too big', { from_line: 2, line_count: 100 }],
] as const) {
  test(`reads to the end when line_count is ${name}`, async () => {
    await write('a\nb\nc\n');

    const result = await read(input);

    assert.equal(result, '2|b\n3|c\n[Lines 2-3 of 3]');
  });
}

test('shows only the first lines of a long file when no part is given', async () => {
  await write(numbered(3000, (number) => `line ${number}`));

  const result = (await read()).split('\n');

  assert.equal(result.length, 101);
  assert.deepEqual(result.slice(99), [
    '100|line 100',
    '[Lines 1-100 of 3000. Find what you need with search_files, or use from_line 101]',
  ]);
});

test('shows a file with many short lines completely when it fits', async () => {
  await write(numbered(1000, () => 'x'));

  const result = (await read()).split('\n');

  assert.equal(result.length, 1000);
  assert.equal(result.at(-1), '1000|x');
});

test('the first look also stops at the limit when the lines are long', async () => {
  await write(numbered(3000, () => 'x'.repeat(1000)));

  const result = await read();

  assert.match(result, /\[Lines 1-18 of 3000\. .* use from_line 19\]$/);
  assert.ok(result.length <= AGENT_LIMIT);
});

test('fills the limit when a part is given, and stops between two lines', async () => {
  await write(numbered(3000, (number) => `line ${number} ${'x'.repeat(20)}`));

  const result = await read({ from_line: 1 });

  const [, last] = result.match(/\n(\d+)\|line \1 x{20}\n\[Lines 1-\1 of 3000\. To read on, use from_line \d+\]$/)!;
  assert.ok(result.endsWith(`use from_line ${Number(last) + 1}]`));
  assert.ok(result.length > AGENT_LIMIT * 0.9 && result.length <= AGENT_LIMIT);
});

test('following the hints shows every line exactly once', async () => {
  await write(numbered(3000, (number) => `line ${number} ${'x'.repeat(number % 90)}`));

  const seen: number[] = [];
  for (let from: number | undefined = 1; from; ) {
    const result = await read({ from_line: from });
    seen.push(...[...result.matchAll(/^(\d+)\|/gm)].map(([, number]) => Number(number)));
    from = Number(result.match(/use from_line (\d+)\]$/)?.[1]) || undefined;
  }

  assert.deepEqual(seen, Array.from({ length: 3000 }, (_, index) => index + 1));
});

test('cuts a line that is too long on its own, and still shows the next one', async () => {
  await write(`${'x'.repeat(50_000)}\nsecond\n`);

  const result = await read();

  assert.match(result, /^1\|x+ \[\d+ more characters in this line\]\n2\|second$/);
  assert.ok(result.length <= AGENT_LIMIT);
});

for (const [name, input, message] of [
  ['a line after the end', { from_line: 9 }, /a\.txt has only 2 lines/],
  ['line 0', { from_line: 0 }, /from_line must be 1 or more/],
  ['a count of 0', { line_count: 0 }, /line_count must be 1 or more/],
] as const) {
  test(`refuses ${name}`, async () => {
    await write('a\nb\n');

    const reading = read(input);

    await assert.rejects(reading, message);
  });
}
