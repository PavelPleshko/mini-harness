import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readdir, readFile, realpath, rename, rm, stat, symlink, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { deleteOldSnapshots } from '../../src/snapshots/delete-old-snapshots.ts';
import { Snapshots } from '../../src/snapshots/snapshots.ts';
import { createChangeTracker } from '../../src/snapshots/track-changes.ts';
import { bash } from '../../src/tools/bash.ts';

let project: string;
let store: string;
let snapshots: Snapshots;
const newFolder = async () => realpath(await mkdtemp(join(tmpdir(), 'mini-harness-')));
beforeEach(async () => {
  project = await newFolder();
  store = join(await newFolder(), 'snapshots');
  snapshots = new Snapshots(project, store);
});

async function write(files: Record<string, string>) {
  for (const [path, text] of Object.entries(files)) {
    await mkdir(dirname(join(project, path)), { recursive: true });
    await writeFile(join(project, path), text);
  }
}
async function changesBy(work: () => Promise<unknown>): Promise<string[]> {
  const before = await snapshots.take();
  await work();
  return (await snapshots.compare(before, await snapshots.take())).map(({ path, change }) => `${change} ${path}`);
}
const hiddenGit = async (...args: string[]) =>
  execFileSync('git', ['--git-dir', join(store, (await readdir(store))[0]!), ...args], { encoding: 'utf8' });

test('finds created, changed and deleted files', async () => {
  await write({ 'a.txt': 'a', 'b.txt': 'b', 'same.txt': 'same' });
  const changes = await changesBy(async () => {
    await write({ 'a.txt': 'new', 'folder/c d "é".txt': 'c' });
    await rm(join(project, 'b.txt'));
  });
  assert.deepEqual(changes, ['changed a.txt', 'deleted b.txt', 'created folder/c d "é".txt']);
  assert.deepEqual(await changesBy(async () => {}), []);
});

test('keeps the exact old content, whatever the project says about line ends', async () => {
  await write({ '.gitattributes': '* text=auto ident\n', 'a.txt': 'one\r\n$Id$\r\n' });
  const snapshot = await snapshots.take();
  await rm(join(project, 'a.txt'));
  assert.equal(await hiddenGit('cat-file', 'blob', `${snapshot}:a.txt`), 'one\r\n$Id$\r\n');
});

test('never stores secret files, even when the project asks for them', async () => {
  await write({ '.gitignore': '!.env\n', '.env': 'SECRET', 'app/.ENV.local': 'SECRET', 'k/x.pem': 'SECRET', '.ssh/config': 'SECRET', '.env.example': 'KEY=' });
  const snapshot = await snapshots.take();
  assert.equal(await hiddenGit('ls-tree', '-r', '--name-only', snapshot), '.env.example\n.gitignore\n');
  assert.doesNotMatch(await hiddenGit('cat-file', '--batch-all-objects', '--batch'), /SECRET/);
});

test('leaves out ignored files, node_modules, big new files and other repositories', async () => {
  await write({ '.gitignore': 'dist/\n', 'dist/a.js': '', 'node_modules/b.js': '', 'big.bin': 'x'.repeat(3_000_000), 'inner/c.js': '' });
  execFileSync('git', ['init', '-q', join(project, 'inner')]);
  assert.equal(await hiddenGit('ls-tree', '-r', '--name-only', await snapshots.take()), '.gitignore\n');
});

test('a known file that grows big is changed, not deleted', async () => {
  await write({ 'a.txt': 'small' });
  assert.deepEqual(await changesBy(() => write({ 'a.txt': 'x'.repeat(3_000_000) })), ['changed a.txt']);
});

test('handles a file that becomes a folder, and a folder that becomes a link', async () => {
  await write({ thing: 'file', 'folder/a.txt': 'a' });
  const changes = await changesBy(async () => {
    await rm(join(project, 'thing'));
    await write({ 'thing/b.txt': 'b' });
    await rename(join(project, 'folder'), join(project, 'moved'));
    await symlink('moved', join(project, 'folder'));
  });
  assert.deepEqual(changes.sort(), [
    'created folder', 'created moved/a.txt', 'created thing/b.txt', 'deleted folder/a.txt', 'deleted thing',
  ]);
});

test('does not touch the Git repository of the project', async () => {
  const git = (...args: string[]) => execFileSync('git', ['-C', project, ...args], { encoding: 'utf8' });
  git('init', '-q');
  await write({ 'staged.txt': 'a', 'new.txt': 'b' });
  git('add', 'staged.txt');
  const index = await readFile(join(project, '.git/index'));
  await snapshots.take();
  assert.deepEqual(await readFile(join(project, '.git/index')), index);
  assert.equal(git('status', '--porcelain'), 'A  staged.txt\n?? new.txt\n');
});

test('only you can open the snapshots', async () => {
  await snapshots.take();
  assert.equal(((await stat(store)).mode & 0o777).toString(8), '700');
});

test('refuses a folder that contains the snapshots', async () => {
  await assert.rejects(new Snapshots(dirname(store), store).take(), /too big/);
});

test('reports what a command changed, also when it fails', async () => {
  const seen: unknown[] = [];
  const trackChanges = createChangeTracker(snapshots, { onChanges: (command, files) => seen.push([command, ...files.map(({ path, change }) => `${change} ${path}`)]), onProblem: (reason) => seen.push(reason) });
  await write({ 'a.txt': 'a' });
  const result = await bash.run({ command: 'mv a.txt b.txt; exit 3' }, { project, trackChanges });
  assert.match(result, /^exit code 3/);
  await bash.run({ command: 'true' }, { project, trackChanges });
  assert.deepEqual(seen, [['mv a.txt b.txt; exit 3', 'deleted a.txt', 'created b.txt']]);
});

test('a problem with the snapshots does not stop the command', async () => {
  const problems: string[] = [];
  const trackChanges = createChangeTracker(new Snapshots(dirname(store), store), {
    onChanges: () => assert.fail(),
    onProblem: (reason) => problems.push(reason),
  });
  assert.equal(await trackChanges('true', async () => 'done'), 'done');
  assert.equal(problems.length, 1);
});

test('deletes only snapshots that were not used for too long', async () => {
  await snapshots.take();
  const [used] = await readdir(store);
  const old = join(store, 'a'.repeat(32));
  const other = join(store, 'other');
  for (const folder of [old, other]) {
    await mkdir(folder);
    await writeFile(join(folder, 'index'), '');
    const longAgo = Date.now() / 1000 - 15 * 24 * 60 * 60;
    await utimes(join(folder, 'index'), longAgo, longAgo);
  }
  await deleteOldSnapshots(store, 14);
  assert.deepEqual((await readdir(store)).sort(), [used, 'other'].sort());
});
