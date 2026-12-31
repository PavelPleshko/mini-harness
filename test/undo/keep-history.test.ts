import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { appendFile, mkdtemp, readdir, readFile, realpath, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createSession, resumeSession } from '../../src/sessions/session-files.ts';
import type { Session } from '../../src/sessions/session.ts';
import { editFile } from '../../src/tools/edit-file.ts';
import { EditHistory } from '../../src/undo/edit-history.ts';

let project: string;
let folder: string;
let session: Session;
let history: EditHistory;
const newFolder = async () => realpath(await mkdtemp(join(tmpdir(), 'mini-harness-')));
const open = (from: Session) => {
  session = from;
  history = new EditHistory(project, session.resumedPiles, (change) => session.saveHistory(change));
};
beforeEach(async () => {
  project = await newFolder();
  folder = await newFolder();
  open(createSession(folder, project));
});

const restart = () => open(resumeSession(folder, project)!);
const read = () => readFile(join(project, 'list.txt'), 'utf8');
const write = (text: string) => writeFile(join(project, 'list.txt'), text);
const edit = (from: string, to: string) =>
  editFile.run({ path: 'list.txt', old_text: from, new_text: to }, { project, onEdit: history.record });
const undo = async () => (await history.planUndo())!.apply();
const redo = async () => (await history.planRedo())!.apply();
const savedFile = async () => join(folder, (await readdir(folder))[0]!);
async function editTwice() {
  await write('one\n');
  await edit('one', 'two');
  await edit('two', 'three');
}

test('undo works after a restart', async () => {
  await editTwice();
  restart();

  await undo();

  assert.equal(await read(), 'two\n');
});

test('redo works after a restart', async () => {
  await editTwice();
  await undo();
  restart();

  await redo();

  assert.equal(await read(), 'three\n');
});

test('an undo after a restart is remembered too', async () => {
  await editTwice();
  restart();
  await undo();
  restart();

  await undo();

  assert.equal(await read(), 'one\n');
  assert.equal(await history.planUndo(), undefined);
});

test('a new edit ends the way forward, also after a restart', async () => {
  await editTwice();
  await undo();
  await edit('two', 'other');

  restart();

  assert.equal(await history.planRedo(), undefined);
});

test('lines you changed while the app was closed stay', async () => {
  await write('one\nmiddle\nlast\n');
  await edit('one', 'two');
  await write('two\nmiddle\nlast\nmine\n');
  restart();

  await undo();

  assert.equal(await read(), 'one\nmiddle\nlast\nmine\n');
});

test('a summary of the chat does not clear the history', async () => {
  await editTwice();
  session.replace([{ role: 'user', content: 'summary' }]);
  restart();

  await undo();

  assert.equal(await read(), 'two\n');
});

test('an edit with nothing left to undo is also gone after a restart', async () => {
  await editTwice();
  await write('mine\n');
  await undo();

  restart();

  assert.equal(session.resumedPiles.done.length, 1);
});

test('skipped edits are also gone after a restart', async () => {
  await writeFile(join(project, 'other.txt'), 'old');
  await editFile.run({ path: 'other.txt', old_text: 'old', new_text: 'new' }, { project, onEdit: history.record });
  await editTwice();
  await rm(join(project, 'list.txt'));
  await undo();

  restart();

  assert.equal(await history.planUndo(), undefined);
});

test('a half-written last line loses only that edit', async () => {
  await editTwice();
  await appendFile(await savedFile(), '{"kind":"step","step":{"edi');
  restart();

  await undo();

  assert.equal(await read(), 'two\n');
});

test('a very big step is named, but its text is not saved', async () => {
  const edits = [{ path: 'big.txt', before: null, after: 'x'.repeat(11_000_000) }];
  history.recordStep({ command: 'make big.txt', edits });

  restart();

  const plan = (await history.planUndo())!;
  assert.deepEqual([plan.files, plan.cannotUndo], [[], ['make big.txt (too big to keep after you quit)']]);
  assert.ok((await stat(await savedFile())).size < 1000);
});

test('a very big step can still be undone before you quit', async () => {
  const big = 'x'.repeat(11_000_000);
  await write(big);
  history.recordStep({ command: 'make list.txt', edits: [{ path: 'list.txt', before: null, after: big }] });

  await undo();

  assert.deepEqual(await readdir(project), []);
});
