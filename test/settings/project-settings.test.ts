import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readProjectSettings, SETTINGS_FILE } from '../../src/settings/project-settings.ts';

let project: string;
beforeEach(async () => {
  project = await mkdtemp(join(tmpdir(), 'mini-harness-'));
});

const write = (text: string) => writeFile(join(project, SETTINGS_FILE), text);

test('reads the command to run after an edit', async () => {
  await write('{ "afterEdit": "npm test" }');

  const settings = await readProjectSettings(project);

  assert.deepEqual(settings, { afterEdit: 'npm test' });
});

test('a project needs no settings file', async () => {
  const settings = await readProjectSettings(project);

  assert.deepEqual(settings, {});
});

for (const [name, text, problem] of [
  ['broken JSON', '{ afterEdit', /not valid JSON/],
  ['a command that is not text', '{ "afterEdit": 5 }', /must be a command/],
  ['an empty command', '{ "afterEdit": " " }', /must be a command/],
] as const) {
  test(`explains ${name}`, async () => {
    await write(text);

    const reading = readProjectSettings(project);

    await assert.rejects(reading, problem);
  });
}
