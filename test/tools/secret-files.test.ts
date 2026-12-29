import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile as read, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { editFile } from '../../src/tools/edit-file.ts';
import { readFile } from '../../src/tools/read-file.ts';
import { searchFiles } from '../../src/tools/search-files.ts';
import { isSecret } from '../../src/tools/secret-files.ts';

let project: string;
beforeEach(async () => {
  project = await mkdtemp(join(tmpdir(), 'mini-harness-'));
  await writeFile(join(project, '.env'), 'TOKEN=abc');
});

test('knows which files hold secrets', () => {
  const secret = ['.env', '.env.local', '.ENV', 'a/.env', 'server.pem', 'a/id_rsa', '.npmrc', '.ssh/config', '.aws/credentials', '.envrc', 'secrets.json', 'service-account.json'];
  const normal = ['.env.example', 'src/env.ts', 'keyboard.ts', 'id_rsa.pub', 'monkey.key.ts', 'README.md'];
  assert.deepEqual(secret.filter((path) => !isSecret(path)), []);
  assert.deepEqual(normal.filter(isSecret), []);
});

test('secret files cannot be read or edited, not even through a link', async () => {
  await symlink(join(project, '.env'), join(project, 'notes.txt'));
  for (const path of ['.env', 'notes.txt']) {
    await assert.rejects(readFile.run({ path }, { project }), /may hold secrets/);
    await assert.rejects(editFile.run({ path, old_text: 'abc', new_text: 'x' }, { project }), /may hold secrets/);
  }
  assert.equal(await read(join(project, '.env'), 'utf8'), 'TOKEN=abc');
});

test('search leaves secret files out', async () => {
  await mkdir(join(project, '.ssh'));
  await writeFile(join(project, '.ssh/config'), 'TOKEN');
  await writeFile(join(project, 'a.js'), 'env.TOKEN');
  assert.equal(await searchFiles.run({ text: 'TOKEN' }, { project }), 'a.js:1: env.TOKEN');
});

test('a project inside a folder with a secret-looking name still works', async () => {
  const inner = join(project, '.ssh');
  await mkdir(inner);
  await writeFile(join(inner, 'a.txt'), 'hi');
  assert.equal(await readFile.run({ path: 'a.txt' }, { project: inner }), '1|hi');
});
