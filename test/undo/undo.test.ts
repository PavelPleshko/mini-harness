import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { editFile } from '../../src/tools/edit-file.ts';
import { EditHistory } from '../../src/undo/edit-history.ts';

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

  const plan = (await history.planUndo())!;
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
  const plan = (await history.planUndo())!;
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
  const plan = (await history.planUndo())!;
  await write('newer\n');
  await assert.rejects(plan.apply(), /changed again/);
  assert.equal(await read(), 'newer\n');
});

test('explains a deleted file', async () => {
  await write('one\n');
  await edit('one', 'two');
  await rm(join(project, 'list.txt'));
  await assert.rejects(history.planUndo(), /list\.txt no longer exists/);
});

test('text that looks like a conflict is kept as it is', async () => {
  const text = '<<<<<<< mine\nx\n=======\ny\n>>>>>>> theirs\n';
  await write(`${text}one\n`);
  await edit('one', 'two');
  await write(`${text}two\nmine\n`);
  await undo();
  assert.match(await read(), /^<<<<<<< mine\nx\n=======\ny\n>>>>>>> theirs\n/);
});
