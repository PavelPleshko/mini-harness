import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createSystemPrompt } from '../../src/context/system-prompt.ts';

const newProject = () => mkdtemp(join(tmpdir(), 'mini-harness-'));

test('names the project folder', async () => {
  const project = await newProject();
  assert.ok((await createSystemPrompt(project)).includes(project));
});

test('adds the instructions of a project that has them', async () => {
  const project = await newProject();
  assert.doesNotMatch(await createSystemPrompt(project), /AGENTS\.md/);

  await writeFile(join(project, 'AGENTS.md'), 'Always use tabs.');
  assert.match(await createSystemPrompt(project), /AGENTS\.md[^]*Always use tabs\./);
});

test('is identical every time, so it can be cached', async () => {
  const project = await newProject();
  assert.equal(await createSystemPrompt(project), await createSystemPrompt(project));
});

test('shortens instructions that would fill the context', async () => {
  const project = await newProject();
  await writeFile(join(project, 'AGENTS.md'), 'x'.repeat(100_000));
  assert.ok((await createSystemPrompt(project)).length < 12_000);
});
