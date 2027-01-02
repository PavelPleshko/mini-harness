import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { Agent } from '../../src/agent/agent.ts';
import { createAfterEdit } from '../../src/hooks/after-edit.ts';
import type { Message, Model, Reply } from '../../src/model/types.ts';
import { Answer, Permissions } from '../../src/permissions/permissions.ts';
import { tools } from '../../src/tools/index.ts';

const options = { skip: process.platform !== 'darwin' && 'the sandbox needs macOS' };

let project: string;
beforeEach(async () => {
  project = await mkdtemp(join(tmpdir(), 'mini-harness-'));
  await writeFile(join(project, 'a.txt'), 'one');
});

const yes = async () => true;

test('tells the model that the command passed, without its output', options, async () => {
  const afterEdit = createAfterEdit({ command: 'echo hello', project, isAllowed: yes });

  const result = await afterEdit();

  assert.equal(result, '"echo hello" ran by itself after this edit and passed.');
});

test('shows the model the output of a command that failed', options, async () => {
  const afterEdit = createAfterEdit({ command: 'echo "a.txt is wrong"; exit 3', project, isAllowed: yes });

  const result = await afterEdit();

  assert.match(result, /failed \(exit code 3\)\. That is normal in the middle of a bigger change, but before you finish, fix the code that your change broke\.\na\.txt is wrong$/);
});

test('shortens a long output', options, async () => {
  const afterEdit = createAfterEdit({ command: 'yes | head -20000; exit 1', project, isAllowed: yes });

  const result = await afterEdit();

  assert.ok(result.length < 4_300);
});

test('runs nothing without permission, and asks only once', options, async () => {
  let asked = 0;
  const isAllowed = async () => (asked++, false);
  const afterEdit = createAfterEdit({ command: 'touch ran', project, isAllowed });

  const results = [await afterEdit(), await afterEdit()];

  assert.deepEqual(results, ['', '']);
  assert.equal(asked, 1);
  assert.equal(existsSync(join(project, 'ran')), false);
});

test('asks again if the question was cancelled', options, async () => {
  const controller = new AbortController();
  const answers = [async () => (controller.abort(), false), yes];
  const afterEdit = createAfterEdit({ command: 'true', project, isAllowed: () => answers.shift()!() });
  await afterEdit(controller.signal);

  const result = await afterEdit();

  assert.match(result, /passed/);
});

test('a check that was cancelled tells the model nothing', options, async () => {
  const controller = new AbortController();
  const shown: string[] = [];
  const onResult = (summary: string) => shown.push(summary);
  const afterEdit = createAfterEdit({ command: 'touch started; sleep 5', project, isAllowed: yes, onResult });
  const cancelling = (async () => {
    while (!existsSync(join(project, 'started'))) await sleep(20);
    controller.abort();
  })();

  const [result] = await Promise.all([afterEdit(controller.signal), cancelling]);

  assert.equal(result, '');
  assert.deepEqual(shown, ['cancelled']);
});

test('runs in the sandbox', options, async () => {
  const outside = join(await mkdtemp(join(tmpdir(), 'mini-harness-')), 'file');
  const afterEdit = createAfterEdit({ command: `touch '${outside}'`, project, isAllowed: yes });

  await afterEdit();

  assert.equal(existsSync(outside), false);
});

const usage = { input_tokens: 1, output_tokens: 1 };
const edit = (id: string, old_text: string, new_text: string) =>
  ({ type: 'tool_use', id, name: 'edit_file', input: { path: 'a.txt', old_text, new_text } }) as const;

async function resultsOf(...content: Reply['content']) {
  const script: Reply[] = [
    { role: 'assistant', content, stop_reason: 'tool_use', usage },
    { role: 'assistant', content: [{ type: 'text', text: 'Done' }], stop_reason: 'end_turn', usage },
  ];
  let last: Message[] = [];
  const model: Model = { send: async (messages) => ((last = structuredClone(messages)), script.shift()!) };
  let runs = 0;
  const afterEdit = async () => (runs++, 'checked');
  const agent = new Agent(model, { project, tools, afterEdit, permissions: new Permissions(async () => Answer.YES) });
  await agent.ask('go');
  return { runs, results: (last.at(-1)!.content as { content: string }[]).map(({ content }) => content) };
}

test('several edits in one reply are checked once, after the last one', async () => {
  const { runs, results } = await resultsOf(edit('1', 'one', 'two'), edit('2', 'two', 'three'));

  assert.equal(runs, 1);
  assert.deepEqual(results, ['Edited a.txt', 'Edited a.txt\n\nchecked']);
});

test('reading a file or a failed edit is not checked', async () => {
  const { runs } = await resultsOf({ type: 'tool_use', id: '1', name: 'read_file', input: { path: 'a.txt' } }, edit('2', 'missing', 'x'));

  assert.equal(runs, 0);
});
