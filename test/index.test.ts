import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, realpathSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const newFolder = () => realpathSync(mkdtempSync(join(tmpdir(), 'mini-harness-')));

function start(command: string, cwd: string, project?: string) {
  const { PROJECT: _, ...env } = process.env;
  return spawnSync(process.execPath, [command], {
    cwd,
    env: { ...env, PROVIDER: 'ollama', ...(project && { PROJECT: project }) },
    input: '/compact\n',
    encoding: 'utf8',
    timeout: 10_000,
  });
}

test('works on the folder it is started in, through a link, and leaves no files there', () => {
  const project = newFolder();
  const link = join(newFolder(), 'mini');
  symlinkSync(resolve('src/index.ts'), link);

  const { status, stdout, stderr } = start(link, project);
  assert.equal(stderr, '');
  assert.equal(status, 0);
  assert.ok(stdout.includes(`about ${project}\n`));
  assert.deepEqual(readdirSync(project), []);
});

test('PROJECT chooses another folder', () => {
  const project = newFolder();
  assert.ok(start(resolve('src/index.ts'), newFolder(), project).stdout.includes(`about ${project}\n`));
});
