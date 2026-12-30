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

test('takes back the edit when nothing else changed', async () => {
  await write('Milk\nBread');
  await edit('Bread', 'Brown bread');
  await undo();
  assert.equal(await read(), 'Milk\nBread');
});

test('takes back only the lines of the AI and keeps yours', async () => {
  await write('Milk\nBread\nApples\nEggs\n');
  await edit('Bread\nApples\nEggs', 'Brown bread\nApples\n12 eggs');
  await write('Milk\nBrown bread\nApples\n6 eggs\nCoffee\n');

  const plan = only(await history.planUndo());
  assert.equal(plan.path, 'list.txt');
  assert.deepEqual(plan.changes, ['- Brown bread', '+ Bread']);
  assert.deepEqual(plan.kept, ['6 eggs', 'Coffee']);
  assert.match(await read(), /Brown bread/, 'planning changes nothing');

  await plan.apply();
  assert.equal(await read(), 'Milk\nBread\nApples\n6 eggs\nCoffee\n');
});

test('changes nothing when you changed every line of the edit', async () => {
  await write('Eggs\n');
  await edit('Eggs', '12 eggs');
  await write('6 eggs\n');
  const plan = only(await history.planUndo());
  assert.deepEqual([plan.changes, plan.kept], [[], ['6 eggs']]);
  await plan.apply();
  assert.equal(await read(), '6 eggs\n');
});

test('goes back one edit at a time, and forward again', async () => {
  await write('one\n');
  await edit('one', 'two');
  await edit('two', 'three');
  await undo();
  assert.equal(await read(), 'two\n');
  await undo();
  assert.equal(await read(), 'one\n');
  assert.equal(await history.planUndo(), undefined);

  await redo();
  await redo();
  assert.equal(await read(), 'three\n');
  assert.equal(await history.planRedo(), undefined);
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
  const plan = only(await history.planUndo());
  await write('newer\n');
  await assert.rejects(plan.apply(), /changed again/);
  assert.equal(await read(), 'newer\n');
});

const other = () => readFile(join(project, 'other.txt'), 'utf8');
async function editOther(from: string, to: string) {
  await writeFile(join(project, 'other.txt'), from);
  await editFile.run({ path: 'other.txt', old_text: from, new_text: to }, { project, onEdit: history.record });
}

test('skips all edits in a file you deleted and offers the next one', async () => {
  await editOther('old', 'new');
  await write('one\n');
  await edit('one', 'two');
  await edit('two', 'three');
  await rm(join(project, 'list.txt'));

  const plan = only(await history.planUndo());
  assert.deepEqual([plan.path, plan.skipped], ['other.txt', ['list.txt', 'list.txt']]);
  await plan.apply();
  assert.equal(await other(), 'old');
  await assert.rejects(read(), { code: 'ENOENT' }, 'your deletion stays');
  assert.equal(await history.planUndo(), undefined);
});

test('skipped edits below the next one stay until it is their turn', async () => {
  await write('one\n');
  await edit('one', 'two');
  await editOther('old', 'new');
  await edit('two', 'three');
  await rm(join(project, 'list.txt'));

  const plan = only(await history.planUndo());
  assert.deepEqual([plan.path, plan.skipped], ['other.txt', ['list.txt']]);
  await plan.apply();
  assert.deepEqual((await history.planUndo())!.skipped, ['list.txt']);
});

test('skipped edits are not lost when you say no and bring the file back', async () => {
  await editOther('old', 'new');
  await write('one\n');
  await edit('one', 'two');
  await rm(join(project, 'list.txt'));
  await history.planUndo();

  await write('two\n');
  await undo();
  assert.equal(await read(), 'one\n');
  assert.equal(await other(), 'new');
});

test('when only skipped edits are left, nothing happens and none are lost', async () => {
  await write('one\n');
  await edit('one', 'two');
  await rm(join(project, 'list.txt'));

  const plan = only(await history.planUndo());
  assert.deepEqual([plan.files, plan.skipped], [[], ['list.txt']]);
  await plan.apply();

  await write('two\n');
  await undo();
  assert.equal(await read(), 'one\n');
});

test('an edit with nothing left to undo does not take the skipped ones with it', async () => {
  await editOther('old', 'new');
  await writeFile(join(project, 'other.txt'), 'mine');
  await write('one\n');
  await edit('one', 'two');
  await rm(join(project, 'list.txt'));

  const plan = only(await history.planUndo());
  assert.deepEqual([plan.path, plan.effect], ['other.txt', Effect.NOTHING]);
  await plan.apply();
  assert.deepEqual((await history.planUndo())!.skipped, ['list.txt']);
});

test('redo also skips a file you deleted', async () => {
  await write('one\n');
  await edit('one', 'two');
  await editOther('old', 'new');
  await undo();
  await undo();
  await rm(join(project, 'list.txt'));

  const plan = only(await history.planRedo());
  assert.deepEqual([plan.path, plan.skipped], ['other.txt', ['list.txt']]);
  await plan.apply();
  assert.equal(await other(), 'new');
});

test('text that looks like a conflict is kept as it is', async () => {
  const text = '<<<<<<< mine\nx\n=======\ny\n>>>>>>> theirs\n';
  await write(`${text}one\n`);
  await edit('one', 'two');
  await write(`${text}two\nmine\n`);
  await undo();
  assert.match(await read(), /^<<<<<<< mine\nx\n=======\ny\n>>>>>>> theirs\n/);
});

const create = (text: string) => createFile.run({ path: 'list.txt', text }, { project, onEdit: history.record });
const exists = () => read().then(() => true, () => false);

test('undo deletes a file the agent created, and redo creates it again', async () => {
  await create('Milk\n');
  assert.equal(only(await history.planUndo()).effect, 'delete');
  await undo();
  assert.equal(await exists(), false);

  assert.equal(only(await history.planRedo()).effect, 'create');
  await redo();
  assert.equal(await read(), 'Milk\n');
  await undo();
  assert.equal(await exists(), false);
});

test('undo keeps your part of a file the agent created', async () => {
  await create('Milk\nBread\nApples\n');
  await write('Milk\nBread\nApples\nCoffee\n');
  const plan = only(await history.planUndo());
  await plan.apply();
  assert.match(await read(), /Coffee/);
});

test('an empty file can be created and undone', async () => {
  await create('');
  await undo();
  assert.equal(await exists(), false);
});

test('skips a created file and its edits when you deleted it', async () => {
  await createFile.run({ path: 'list.txt', text: 'one\n' }, { project, onEdit: history.record });
  await edit('one', 'two');
  await rm(join(project, 'list.txt'));
  const plan = only(await history.planUndo());
  assert.deepEqual([plan.files, plan.skipped], [[], ['list.txt', 'list.txt']]);
});

test('redo does not overwrite a file you made in the meantime', async () => {
  await create('Milk\n');
  await undo();
  await write('mine\n');
  await redo();
  assert.match(await read(), /mine/);
});
