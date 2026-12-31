import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { appendFile, mkdtemp, readdir, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Message } from '../../src/model/types.ts';
import { createSession, resumeSession } from '../../src/sessions/session-files.ts';

let folder: string;
beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), 'mini-harness-'));
});

const says = (content: string): Message => ({ role: 'user', content });
const onlyFile = async () => join(folder, (await readdir(folder))[0]!);
const resume = (project = '/project') => resumeSession(folder, project);

test('a resumed session has the same messages', () => {
  const session = createSession(folder, '/project');
  session.append([says('one')]);
  session.append([says('two')]);

  const resumed = resume();

  assert.deepEqual(resumed?.messages, [says('one'), says('two')]);
});

test('a resumed session keeps saving', () => {
  createSession(folder, '/project').append([says('one')]);

  resume()!.append([says('two')]);

  assert.deepEqual(resume()?.messages, [says('one'), says('two')]);
});

test('after a summary, only the summary is resumed', () => {
  const session = createSession(folder, '/project');
  session.append([says('one'), says('two')]);
  session.replace([says('summary')]);
  session.append([says('three')]);

  const resumed = resume();

  assert.deepEqual(resumed?.messages, [says('summary'), says('three')]);
});

test('resumes the newest session of the same project', async () => {
  for (const [project, text] of [['/a', 'old'], ['/a', 'new'], ['/b', 'other']] as const) {
    createSession(folder, project).append([says(text)]);
    await new Promise((resolve) => setTimeout(resolve, 5));
  }

  const resumed = resume('/a');

  assert.deepEqual(resumed?.messages, [says('new')]);
});

test('resumes nothing for a project without a chat', () => {
  createSession(folder, '/a').append([says('one')]);

  const resumed = resume('/other');

  assert.equal(resumed, undefined);
});

test('resumes nothing when no chat was ever saved', () => {
  const missing = join(folder, 'missing');

  const resumed = resumeSession(missing, '/a');

  assert.equal(resumed, undefined);
});

test('survives a crash in the middle of a write', async () => {
  createSession(folder, '/project').append([says('one')]);
  await appendFile(await onlyFile(), '{"kind":"append","mess');

  resume()?.append([says('two')]);

  assert.deepEqual(resume()?.messages, [says('one'), says('two')]);
});

test('writes nothing for an empty chat', async () => {
  createSession(folder, '/project');

  assert.deepEqual(await readdir(folder), []);
});

test('only you can read a saved chat', async () => {
  createSession(folder, '/project').append([says('one')]);

  const { mode } = await stat(await onlyFile());

  assert.equal(mode & 0o777, 0o600);
});

test('opens a chat that was saved before the undo history was kept', async () => {
  const lines = [{ kind: 'start', project: '/project' }, { kind: 'append', messages: [says('one')] }];
  await writeFile(join(folder, 'old.jsonl'), lines.map((line) => `${JSON.stringify(line)}\n`).join(''));

  const resumed = resume()!;

  assert.deepEqual(resumed.messages, [says('one')]);
  assert.deepEqual(resumed.resumedPiles, { done: [], undone: [] });
});
