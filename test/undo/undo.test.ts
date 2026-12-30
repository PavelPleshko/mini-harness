import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { editFile } from '../../src/tools/edit-file.ts';
import { writeFile as createFile } from '../../src/tools/write-file.ts';
import { EditHistory, Effect, type Plan } from '../../src/undo/edit-history.ts';

let project: string;
let history: EditHistory;
beforeEach(async () => {
  project = await realpath(await mkdtemp(join(tmpdir(), 'mini-harness-')));
  history = new EditHistory(project);
});

const write = (text: string) => writeFile(join(project, 'list.txt'), text);
const read = () => readFile(join(project, 'list.txt'), 'utf8');
const edit = (old_text: string, new_text: string) =>
  editFile.run({ path: 'list.txt', old_text, new_text }, { project, onEdit: history.record });
const only = (plan: Plan | undefined) => ({ ...plan!.files[0]!, ...plan! });
const undo = async () => (await history.planUndo())!.apply();
const redo = async () => (await history.planRedo())!.apply();

const readOther = () => readFile(join(project, 'other.txt'), 'utf8');
async function editOther(from: string, to: string) {
  await writeFile(join(project, 'other.txt'), from);
  await editFile.run({ path: 'other.txt', old_text: from, new_text: to }, { project, onEdit: history.record });
}
const deleteList = () => rm(join(project, 'list.txt'));
const create = (text: string) => createFile.run({ path: 'list.txt', text }, { project, onEdit: history.record });
const exists = () => read().then(() => true, () => false);

test('takes back the edit when nothing else changed', async () => {
  await write('Milk\nBread');
  await edit('Bread', 'Brown bread');

  await undo();

  assert.equal(await read(), 'Milk\nBread');
});

async function editAndChangeSomeLines() {
  await write('Milk\nBread\nApples\nEggs\n');
  await edit('Bread\nApples\nEggs', 'Brown bread\nApples\n12 eggs');
  await write('Milk\nBrown bread\nApples\n6 eggs\nCoffee\n');
}

test('the plan shows what goes and what stays, and changes nothing', async () => {
  await editAndChangeSomeLines();

  const plan = only(await history.planUndo());

  assert.equal(plan.path, 'list.txt');
  assert.deepEqual(plan.changes, ['- Brown bread', '+ Bread']);
  assert.deepEqual(plan.kept, ['6 eggs', 'Coffee']);
  assert.match(await read(), /Brown bread/);
});

test('takes back only the lines of the AI and keeps yours', async () => {
  await editAndChangeSomeLines();

  await undo();

  assert.equal(await read(), 'Milk\nBread\nApples\n6 eggs\nCoffee\n');
});

test('changes nothing when you changed every line of the edit', async () => {
  await write('Eggs\n');
  await edit('Eggs', '12 eggs');
  await write('6 eggs\n');

  await undo();

  assert.equal(await read(), '6 eggs\n');
});

async function editTwice() {
  await write('one\n');
  await edit('one', 'two');
  await edit('two', 'three');
}

test('takes back only the last edit', async () => {
  await editTwice();

  await undo();

  assert.equal(await read(), 'two\n');
});

test('goes back to the start, one edit at a time', async () => {
  await editTwice();
  await undo();

  await undo();

  assert.equal(await read(), 'one\n');
  assert.equal(await history.planUndo(), undefined);
});

test('goes forward again, one edit at a time', async () => {
  await editTwice();
  await undo();
  await undo();
  await redo();

  await redo();

  assert.equal(await read(), 'three\n');
  assert.equal(await history.planRedo(), undefined);
});

test('an edit that was redone can be undone again', async () => {
  await editTwice();
  await undo();
  await redo();

  await undo();

  assert.equal(await read(), 'two\n');
});

test('redo brings back exactly what undo took away', async () => {
  await write('a\nb\nc\n');
  await edit('a', 'A');
  await write('A\nb\nc\nmine\n');
  await undo();

  await redo();

  assert.equal(await read(), 'A\nb\nc\nmine\n');
});

test('a new edit ends the way forward', async () => {
  await write('one\n');
  await edit('one', 'two');
  await undo();

  await edit('one', 'other');

  assert.equal(await history.planRedo(), undefined);
});

test('a plan that was not applied can be asked for again', async () => {
  await write('one\n');
  await edit('one', 'two');
  await history.planUndo();

  await undo();

  assert.equal(await read(), 'one\n');
});

test('refuses when the file changed after the plan was shown', async () => {
  await write('one\n');
  await edit('one', 'two');
  const plan = (await history.planUndo())!;
  await write('newer\n');

  const applying = plan.apply();

  await assert.rejects(applying, /changed again/);
  assert.equal(await read(), 'newer\n');
});

test('offers the next edit when you deleted the file of the last ones', async () => {
  await editOther('old', 'new');
  await editTwice();
  await deleteList();

  const plan = only(await history.planUndo());

  assert.deepEqual([plan.path, plan.skipped], ['other.txt', ['list.txt', 'list.txt']]);
});

test('undo leaves a file you deleted alone and forgets its edits', async () => {
  await editOther('old', 'new');
  await editTwice();
  await deleteList();

  await undo();

  assert.equal(await readOther(), 'old');
  assert.equal(await exists(), false);
  assert.equal(await history.planUndo(), undefined);
});

test('skipped edits below the next one stay until it is their turn', async () => {
  await write('one\n');
  await edit('one', 'two');
  await editOther('old', 'new');
  await edit('two', 'three');
  await deleteList();

  await undo();

  const next = (await history.planUndo())!;
  assert.equal(await readOther(), 'old');
  assert.deepEqual(next.skipped, ['list.txt']);
});

test('skipped edits are not lost when you say no and bring the file back', async () => {
  await editOther('old', 'new');
  await write('one\n');
  await edit('one', 'two');
  await deleteList();
  await history.planUndo();
  await write('two\n');

  await undo();

  assert.equal(await read(), 'one\n');
  assert.equal(await readOther(), 'new');
});

test('offers no file when only skipped edits are left', async () => {
  await write('one\n');
  await edit('one', 'two');
  await deleteList();

  const plan = (await history.planUndo())!;

  assert.deepEqual([plan.files, plan.skipped], [[], ['list.txt']]);
});

test('an undo without anything to do loses no skipped edits', async () => {
  await write('one\n');
  await edit('one', 'two');
  await deleteList();

  await undo();

  assert.deepEqual((await history.planUndo())!.skipped, ['list.txt']);
});

test('an edit with nothing left to undo does not take the skipped ones with it', async () => {
  await editOther('old', 'new');
  await writeFile(join(project, 'other.txt'), 'mine');
  await write('one\n');
  await edit('one', 'two');
  await deleteList();

  await undo();

  const next = (await history.planUndo())!;
  assert.equal(await readOther(), 'mine');
  assert.deepEqual([next.files, next.skipped], [[], ['list.txt']]);
});

test('redo also skips a file you deleted', async () => {
  await write('one\n');
  await edit('one', 'two');
  await editOther('old', 'new');
  await undo();
  await undo();
  await deleteList();

  await redo();

  assert.equal(await readOther(), 'new');
  assert.equal(await exists(), false);
});

test('text that looks like a conflict is kept as it is', async () => {
  const text = '<<<<<<< mine\nx\n=======\ny\n>>>>>>> theirs\n';
  await write(`${text}one\n`);
  await edit('one', 'two');
  await write(`${text}two\nmine\n`);

  await undo();

  assert.ok((await read()).startsWith(text));
});

test('the plan says that a created file will be deleted', async () => {
  await create('Milk\n');

  const plan = only(await history.planUndo());

  assert.equal(plan.effect, Effect.DELETE);
});

test('undo deletes a file the agent created', async () => {
  await create('Milk\n');

  await undo();

  assert.equal(await exists(), false);
});

test('redo creates the file again', async () => {
  await create('Milk\n');
  await undo();

  await redo();

  assert.equal(await read(), 'Milk\n');
});

test('undo keeps your part of a file the agent created', async () => {
  await create('Milk\nBread\nApples\n');
  await write('Milk\nBread\nApples\nCoffee\n');

  await undo();

  assert.match(await read(), /Coffee/);
});

test('an empty created file can be undone', async () => {
  await create('');

  await undo();

  assert.equal(await exists(), false);
});

test('skips a created file and its edits when you deleted it', async () => {
  await create('one\n');
  await edit('one', 'two');
  await deleteList();

  const plan = (await history.planUndo())!;

  assert.deepEqual([plan.files, plan.skipped], [[], ['list.txt', 'list.txt']]);
});

test('redo does not overwrite a file you made in the meantime', async () => {
  await create('Milk\n');
  await undo();
  await write('mine\n');

  await redo();

  assert.match(await read(), /mine/);
});
