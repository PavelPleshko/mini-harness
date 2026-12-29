import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createReadFile } from '../../src/tools/read-file.ts';

const parent = await mkdtemp(join(tmpdir(), 'mini-harness-'));
const root = join(parent, 'project');
await mkdir(root);
await writeFile(join(root, 'hello.txt'), 'hi there');
await writeFile(join(parent, 'secret.txt'), 'private');
const readFile = createReadFile(root);

test('reads a file in the project', async () => {
  assert.equal(await readFile.run({ path: 'hello.txt' }), 'hi there');
});

test('refuses paths outside the project', async () => {
  await assert.rejects(readFile.run({ path: '../secret.txt' }), /outside the project/);
  await assert.rejects(readFile.run({ path: join(parent, 'secret.txt') }), /outside the project/);
});

test('checks the input, because the model wrote it', async () => {
  await assert.rejects(readFile.run({ file: 'hello.txt' }), /"path" must be a string/);
  await assert.rejects(readFile.run(null), /"path" must be a string/);
});
