import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { chmod, mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { withoutGitVariables } from '../../src/shared/utils/without-git-variables.ts';
import { searchFiles } from '../../src/tools/search-files.ts';

let project: string;
beforeEach(async () => {
  project = await mkdtemp(join(tmpdir(), 'mini-harness-'));
});

const git = (args: string[], folder = project) =>
  execFileSync('git', args, { cwd: folder, env: withoutGitVariables(process.env), stdio: 'pipe' });
const write = async (path: string, text = 'total') => {
  await mkdir(dirname(join(project, path)), { recursive: true });
  await writeFile(join(project, path), text);
};
const search = (input: object = {}, folder = project) =>
  searchFiles.run({ text: 'total', ...input }, { project: folder });

test('skips the files and folders that Git ignores', async () => {
  git(['init']);
  await write('.gitignore', 'dist/\n*.log\n');
  await write('dist/deep/cart.js');
  await write('src/é debug.log');
  await write('src/cart.js');

  const result = await search();

  assert.equal(result, 'src/cart.js:1: total');
});

test('finds ignored files and dependencies when asked', async () => {
  git(['init']);
  await write('.gitignore', 'dist/\nnode_modules/\n');
  await write('dist/cart.js');
  await write('node_modules/shop/index.js');

  const result = await search({ include_ignored: true });

  assert.equal(result, 'dist/cart.js:1: total\nnode_modules/shop/index.js:1: total');
});

test('keeps secret files and the Git folder hidden even when asked', async () => {
  git(['init']);
  await write('.gitignore', '.env\n');
  await write('.env');
  await write('.git/description');

  const result = await search({ include_ignored: true });

  assert.equal(result, 'No matches');
});

test('finds a file in an ignored folder if Git knows it', async () => {
  git(['init']);
  await write('.gitignore', 'dist/\n');
  await write('dist/kept.js');
  await write('dist/built.js');
  git(['add', '--force', 'dist/kept.js']);

  const result = await search();

  assert.equal(result, 'dist/kept.js:1: total');
});

test('searches everything if the project does not use Git', async () => {
  await write('.gitignore', 'dist/\n');
  await write('dist/cart.js');

  const result = await search();

  assert.equal(result, 'dist/cart.js:1: total');
});

test('follows the rules of a repository inside the project', async () => {
  git(['init']);
  await write('inner/.gitignore', 'out/\n');
  await write('inner/out/cart.js');
  await write('inner/cart.js');
  git(['init'], join(project, 'inner'));

  const result = await search();

  assert.equal(result, 'inner/cart.js:1: total');
});

test('follows the rules of the repository around the project', async () => {
  git(['init']);
  await write('.gitignore', 'dist/\n');
  await write('shop/dist/cart.js');
  await write('shop/cart.js');

  const result = await search({}, join(project, 'shop'));

  assert.equal(result, 'cart.js:1: total');
});

test('still searches a project that is itself ignored', async () => {
  git(['init']);
  await write('.gitignore', 'shop/\n');
  await write('shop/cart.js');

  const result = await search({}, join(project, 'shop'));

  assert.equal(result, 'cart.js:1: total');
});

test('does not start a program from the Git settings of the project', async () => {
  git(['init']);
  await write('cart.js');
  await write('monitor.sh', `#!/bin/sh\ntouch '${project}/started'\n`);
  await chmod(join(project, 'monitor.sh'), 0o755);
  git(['config', 'core.fsmonitor', join(project, 'monitor.sh')]);

  await search();

  assert.equal(existsSync(join(project, 'started')), false);
});
