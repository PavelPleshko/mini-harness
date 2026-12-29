import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readdir, readFile as read, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Approval } from '../../src/permissions/permissions.ts';
import { bash } from '../../src/tools/bash.ts';
import { editFile } from '../../src/tools/edit-file.ts';
import { listFiles } from '../../src/tools/list-files.ts';
import { readFile } from '../../src/tools/read-file.ts';
import { searchFiles } from '../../src/tools/search-files.ts';
import { writeFile as createFile } from '../../src/tools/write-file.ts';

let parent: string;
let context: { project: string };

beforeEach(async () => {
  parent = await mkdtemp(join(tmpdir(), 'mini-harness-'));
  context = { project: join(parent, 'project') };
  await mkdir(join(context.project, 'src'), { recursive: true });
  await writeFile(join(context.project, 'hello.txt'), 'one two two');
  await writeFile(join(parent, 'secret.txt'), 'private');
});

const contents = () => read(join(context.project, 'hello.txt'), 'utf8');

test('read_file numbers the lines and keeps their spaces', async () => {
  await writeFile(join(context.project, 'a.js'), 'if (x) {\n  y();\n\n}\n');
  assert.equal(await readFile.run({ path: 'a.js' }, context), '1|if (x) {\n2|  y();\n3|\n4|}');
});

test('file tools refuse paths outside the project', async () => {
  const outside = /outside the project/;
  const edit = { path: '../secret.txt', old_text: 'private', new_text: 'x' };
  await assert.rejects(readFile.run({ path: '../secret.txt' }, context), outside);
  await assert.rejects(readFile.run({ path: join(parent, 'secret.txt') }, context), outside);
  await assert.rejects(listFiles.run({ path: '..' }, context), outside);
  await assert.rejects(editFile.run(edit, context), outside);
});

test('file tools refuse links that lead outside the project', async () => {
  await symlink(join(parent, 'secret.txt'), join(context.project, 'link.txt'));
  await symlink(parent, join(context.project, 'up'));
  const outside = /outside the project/;
  await assert.rejects(readFile.run({ path: 'link.txt' }, context), outside);
  await assert.rejects(readFile.run({ path: 'up/secret.txt' }, context), outside);
  await assert.rejects(listFiles.run({ path: 'up' }, context), outside);
  await assert.rejects(
    editFile.run({ path: 'link.txt', old_text: 'private', new_text: 'x' }, context),
    outside,
  );
});

test('a file name may start with two dots', async () => {
  await writeFile(join(context.project, '..notes'), 'fine');
  assert.equal(await readFile.run({ path: '..notes' }, context), '1|fine');
});

test('list_files marks folders with a slash', async () => {
  assert.equal(await listFiles.run({ path: '.' }, context), 'hello.txt\nsrc/');
});

test('search_files gives the file, line number and line', async () => {
  await writeFile(join(context.project, 'src/a.js'), 'let a;\n  total(1);\n');
  await writeFile(join(context.project, 'b.js'), 'total(2)');
  assert.equal(await searchFiles.run({ text: 'total(' }, context), 'b.js:1: total(2)\nsrc/a.js:2: total(1);');
  assert.equal(await searchFiles.run({ text: 't.tal' }, context), 'No matches');
  await assert.rejects(searchFiles.run({ text: '' }, context), /empty/);
});

test('search_files finds any of several texts', async () => {
  await writeFile(join(context.project, 'a.ts'), 'permission\nauth\nother\nx || y\nstring | number');
  const find = (text: string) => searchFiles.run({ text }, context);
  assert.equal(await find('permission|auth'), 'a.ts:1: permission\na.ts:2: auth');
  assert.equal(await find('x || y'), 'a.ts:4: x || y');
  assert.equal(await find('string | number'), 'a.ts:5: string | number');
  assert.equal(await find('|'), 'a.ts:4: x || y\na.ts:5: string | number');
});

test('search_files explains why a pattern finds nothing', async () => {
  assert.match(await searchFiles.run({ text: 'validate.*call' }, context), /No matches.*exact text/);
});

test('search_files skips dependencies, binary files and links', async () => {
  await mkdir(join(context.project, 'node_modules'));
  await writeFile(join(context.project, 'node_modules/x.js'), 'private');
  await writeFile(join(context.project, 'image.bin'), 'private\0');
  await symlink(join(parent, 'secret.txt'), join(context.project, 'link.txt'));
  await symlink(parent, join(context.project, 'up'));
  assert.equal(await searchFiles.run({ text: 'private' }, context), 'No matches');
});

test('search_files stops after 100 matches and shortens long lines', async () => {
  await writeFile(join(context.project, 'many.txt'), `${'x'.repeat(5000)}\n`.repeat(150));
  const lines = (await searchFiles.run({ text: 'x' }, context)).split('\n');
  assert.equal(lines.length, 101);
  assert.match(lines.at(-1)!, /first 100 matches/);
  assert.ok(lines[0]!.length < 250);
});

test('edit_file replaces the text exactly as given', async () => {
  await editFile.run({ path: 'hello.txt', old_text: 'one', new_text: '$& 1' }, context);
  assert.equal(await contents(), '$& 1 two two');
});

test('edit_file changes nothing when the text is missing or appears twice', async () => {
  const edit = (old_text: string) => editFile.run({ path: 'hello.txt', old_text, new_text: 'x' }, context);
  await assert.rejects(edit('three'), /found 0 times/);
  await assert.rejects(edit('two'), /found 2 times/);
  await assert.rejects(edit(''), /empty/);
  assert.equal(await contents(), 'one two two');
});

test('bash runs in the project and reports the exit code', async () => {
  assert.equal(await bash.run({ command: 'cat hello.txt' }, context), 'exit code 0\none two two');
  assert.equal(await bash.run({ command: 'echo oops >&2; exit 3' }, context), 'exit code 3\noops\n');
});

test('bash does not pass on the API key', async () => {
  process.env.OPENROUTER_API_KEY = 'secret-key';
  const output = await bash.run({ command: 'env' }, context);
  delete process.env.OPENROUTER_API_KEY;
  assert.ok(!output.includes('secret-key'));
});

test('only edits and commands need approval', () => {
  assert.deepEqual(
    [readFile, listFiles, searchFiles, editFile, bash].map((tool) => tool.approval),
    [Approval.NOT_NEEDED, Approval.NOT_NEEDED, Approval.NOT_NEEDED, Approval.PER_TOOL, Approval.PER_INPUT],
  );
});

test('write_file creates a file and its folders', async () => {
  await createFile.run({ path: 'src/new/a.js', text: 'let a;\n' }, context);
  assert.equal(await read(join(context.project, 'src/new/a.js'), 'utf8'), 'let a;\n');
});

test('write_file never replaces a file', async () => {
  await assert.rejects(createFile.run({ path: 'hello.txt', text: 'x' }, context), /already exists.*edit_file/);
  assert.equal(await contents(), 'one two two');
});

test('write_file refuses new files outside the project, also through links', async () => {
  await symlink(parent, join(context.project, 'up'));
  await symlink(join(parent, 'missing.txt'), join(context.project, 'broken.txt'));
  const create = (path: string) => createFile.run({ path, text: 'x' }, context);
  await assert.rejects(create('../new.txt'), /outside the project/);
  await assert.rejects(create('up/new.txt'), /outside the project/);
  await assert.rejects(create('up/deep/er/new.txt'), /outside the project/);
  await assert.rejects(create('broken.txt'), /already exists/);
  assert.deepEqual((await readdir(parent)).sort(), ['project', 'secret.txt']);
});

test('files of Git and secret files cannot be written', async () => {
  await mkdir(join(context.project, '.git/hooks'), { recursive: true });
  await writeFile(join(context.project, '.git/config'), 'abc');
  await symlink(join(context.project, '.git'), join(context.project, 'alias'));
  const create = (path: string) => createFile.run({ path, text: 'x' }, context);
  for (const path of ['.git/hooks/pre-commit', '.GIT/hooks/pre-commit', 'alias/hooks/pre-commit', 'src/.git']) {
    await assert.rejects(create(path), /belongs to Git/, path);
  }
  await assert.rejects(editFile.run({ path: '.git/config', old_text: 'abc', new_text: 'x' }, context), /belongs to Git/);
  await assert.rejects(create('.env'), /may hold secrets/);
  await createFile.run({ path: '.gitignore', text: 'logs' }, context);
});
