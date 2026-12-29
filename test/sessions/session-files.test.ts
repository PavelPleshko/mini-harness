import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { appendFile, mkdtemp, readdir, stat } from 'node:fs/promises';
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

test('a resumed session has the same messages and keeps saving', () => {
  const session = createSession(folder, '/project');
  session.append([says('one')]);
  session.append([says('two')]);

  const resumed = resumeSession(folder, '/project')!;
  assert.deepEqual(resumed.messages, [says('one'), says('two')]);

  resumed.append([says('three')]);
  assert.equal(resumeSession(folder, '/project')?.messages.length, 3);
});

test('after a summary, only the summary is resumed', () => {
  const session = createSession(folder, '/project');
  session.append([says('one'), says('two')]);
  session.replace([says('summary')]);
  session.append([says('three')]);

  assert.deepEqual(resumeSession(folder, '/project')?.messages, [says('summary'), says('three')]);
});

test('resumes the newest session of the same project', async () => {
  for (const [project, text] of [['/a', 'old'], ['/a', 'new'], ['/b', 'other']] as const) {
    createSession(folder, project).append([says(text)]);
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  assert.deepEqual(resumeSession(folder, '/a')?.messages, [says('new')]);
  assert.equal(resumeSession(folder, '/c'), undefined);
  assert.equal(resumeSession(join(folder, 'missing'), '/a'), undefined);
});

test('survives a crash in the middle of a write', async () => {
  createSession(folder, '/project').append([says('one')]);
  await appendFile(await onlyFile(), '{"kind":"append","mess');

  resumeSession(folder, '/project')?.append([says('two')]);
  assert.deepEqual(resumeSession(folder, '/project')?.messages, [says('one'), says('two')]);
});

test('writes nothing for an empty chat, and keeps files private', async () => {
  const session = createSession(folder, '/project');
  assert.deepEqual(await readdir(folder), []);

  session.append([says('one')]);
  assert.equal((await stat(await onlyFile())).mode & 0o777, 0o600);
});
