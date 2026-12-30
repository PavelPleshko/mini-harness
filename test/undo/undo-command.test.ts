import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { chmod, mkdir, mkdtemp, readdir, readFile, realpath, rename, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { Snapshots } from '../../src/snapshots/snapshots.ts';
import { createChangeTracker, type TrackChanges } from '../../src/snapshots/track-changes.ts';
import { editFile } from '../../src/tools/edit-file.ts';
import { describeForModel } from '../../src/undo/describe-for-model.ts';
import { EditHistory } from '../../src/undo/edit-history.ts';

let project: string;
let history: EditHistory;
let trackChanges: TrackChanges;
const newFolder = async () => realpath(await mkdtemp(join(tmpdir(), 'mini-harness-')));
beforeEach(async () => {
  project = await newFolder();
  history = new EditHistory(project);
  trackChanges = createChangeTracker(new Snapshots(project, await newFolder()), {
    onChanges: (command, files) =>
      history.recordStep({
        command,
        edits: files.flatMap(({ edit }) => edit ?? []),
        cannotUndo: files.filter(({ edit }) => !edit).map(({ path }) => path),
      }),
    onProblem: (reason) => assert.fail(reason),
  });
});

const at = (path: string) => join(project, path);
const command = (work: () => Promise<unknown>) => trackChanges('some command', work);
const undo = async () => (await history.planUndo())!.apply();
const redo = async () => (await history.planRedo())!.apply();
async function write(files: Record<string, string | Buffer>) {
  for (const [path, content] of Object.entries(files)) {
    await mkdir(dirname(at(path)), { recursive: true });
    await writeFile(at(path), content);
  }
}
async function files(): Promise<Record<string, string>> {
  const entries = await readdir(project, { recursive: true, withFileTypes: true });
  const paths = entries.filter((entry) => entry.isFile()).map((entry) => join(entry.parentPath, entry.name));
  const read = async (path: string) => [path.slice(project.length + 1), await readFile(path, 'latin1')];
  return Object.fromEntries(await Promise.all(paths.sort().map(read)));
}

async function changeSomeFiles() {
  await write({ 'a.txt': 'a\n', 'folder/c.txt': 'c\n' });
  const before = await files();
  await command(async () => {
    await write({ 'a.txt': 'A\n', 'new/d.txt': 'd\n' });
    await rm(at('folder'), { recursive: true });
  });
  return { before, after: await files() };
}

test('one undo takes back everything a command did', async () => {
  const { before } = await changeSomeFiles();

  await undo();

  assert.deepEqual(await files(), before);
  assert.equal(await history.planUndo(), undefined);
});

test('redo repeats everything the command did', async () => {
  const { after } = await changeSomeFiles();
  await undo();

  await redo();

  assert.deepEqual(await files(), after);
});

test('a repeated command can be undone again', async () => {
  const { before } = await changeSomeFiles();
  await undo();
  await redo();

  await undo();

  assert.deepEqual(await files(), before);
});

test('the plan names the command', async () => {
  await changeSomeFiles();

  const plan = await history.planUndo();

  assert.equal(plan!.command, 'some command');
});

test('lines you changed later stay', async () => {
  await write({ 'a.txt': 'one\ntwo\nthree\n' });
  await command(() => write({ 'a.txt': 'ONE\ntwo\nthree\n' }));
  await write({ 'a.txt': 'ONE\ntwo\nthree\nmine\n' });

  await undo();

  assert.deepEqual(await files(), { 'a.txt': 'one\ntwo\nthree\nmine\n' });
});

test('a file you deleted later stays deleted', async () => {
  await write({ 'a.txt': 'a\n', 'b.txt': 'b\n' });
  await command(() => write({ 'a.txt': 'A\n', 'b.txt': 'B\n' }));
  await rm(at('b.txt'));

  await undo();

  assert.deepEqual(await files(), { 'a.txt': 'a\n' });
});

test('a command is undone before the edit that came earlier', async () => {
  await write({ 'a.txt': 'one\n' });
  await editFile.run({ path: 'a.txt', old_text: 'one', new_text: 'two' }, { project, onEdit: history.record });
  await command(() => rename(at('a.txt'), at('b.txt')));

  await undo();

  assert.deepEqual(await files(), { 'a.txt': 'two\n' });
});

test('the earlier edit can be undone after the command', async () => {
  await write({ 'a.txt': 'one\n' });
  await editFile.run({ path: 'a.txt', old_text: 'one', new_text: 'two' }, { project, onEdit: history.record });
  await command(() => rename(at('a.txt'), at('b.txt')));
  await undo();

  await undo();

  assert.deepEqual(await files(), { 'a.txt': 'one\n' });
});

test('brings back an image byte for byte', async () => {
  const image = Buffer.from([0x89, 0x50, 0, 0xff, 0xfe, 10, 13, 0]);
  await write({ 'a.png': image });
  await command(() => rm(at('a.png')));

  await undo();

  assert.deepEqual(await readFile(at('a.png')), image);
});

test('does not replace an image you changed later', async () => {
  const mine = Buffer.from([2, 0, 0xff]);
  await write({ 'a.png': Buffer.from([0, 0xff]) });
  await command(() => write({ 'a.png': Buffer.from([1, 0, 0xff]) }));
  await write({ 'a.png': mine });

  await undo();

  assert.deepEqual(await readFile(at('a.png')), mine);
});

test('a deleted script can still be run after undo', async () => {
  await write({ 'run.sh': 'echo hi\n' });
  await chmod(at('run.sh'), 0o755);
  await command(() => rm(at('run.sh')));

  await undo();

  const { mode } = await stat(at('run.sh'));
  assert.equal(mode & 0o111, 0o111);
});

test('a file that became a folder becomes a file again', async () => {
  await write({ thing: 'file\n' });
  await command(async () => {
    await rm(at('thing'));
    await write({ 'thing/deep/b.txt': 'b\n' });
  });

  await undo();

  assert.deepEqual(await files(), { thing: 'file\n' });
});

test('when one file cannot be written, the others are put back', async () => {
  await write({ 'a.txt': 'a\n', thing: 'file\n' });
  await command(async () => {
    await rm(at('thing'));
    await write({ 'a.txt': 'A\n', 'thing/b.txt': 'b\n' });
  });
  await write({ 'thing/mine.txt': 'mine\n' });
  const before = await files();

  const undoing = undo();

  await assert.rejects(undoing);
  assert.deepEqual(await files(), before);
  assert.ok(await history.planUndo(), 'you can try again');
});

test('names what it cannot undo', async () => {
  await write({ 'a.txt': 'a\n' });
  await command(() => symlink('a.txt', at('link')));

  const plan = (await history.planUndo())!;

  assert.deepEqual([plan.files, plan.cannotUndo], [[], ['link']]);
});

test('undoes a command that changed many files', async () => {
  const many = (text: string) => Object.fromEntries(Array.from({ length: 300 }, (_, index) => [`${index}.txt`, text]));
  await write(many('one\n'));
  await command(() => write(many('two\n')));

  await undo();

  assert.deepEqual(new Set(Object.values(await files())), new Set(['one\n']));
});

test('the model gets the command and its effects, but not too much text', async () => {
  await write({ 'a.txt': 'a\n', 'b.txt': 'b\n' });
  await command(async () => {
    await rm(at('a.txt'));
    await write({ 'b.txt': 'x\n'.repeat(10_000) });
  });
  const plan = (await history.planUndo())!;

  const text = describeForModel('undo', plan);

  assert.match(text, /^I used \/undo for the changes of this command: some command\n/);
  assert.match(text, /\nEffect on a\.txt: create\nEffect on b\.txt: change\n/);
  assert.ok(text.length < 4200);
});
