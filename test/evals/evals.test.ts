import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findProblem, inTemporaryProject, runTask, writeFiles } from '../../evals/run-task.ts';
import { tasks } from '../../evals/tasks.ts';
import type { Model, ReplyBlock } from '../../src/model/types.ts';

const options = { skip: process.platform !== 'darwin' && 'the sandbox needs macOS', concurrency: 4 };

test('every check fails when nothing was done, and passes for a right solution', options, async (t) => {
  await Promise.all(
    tasks.map((task) =>
      t.test(task.name, () =>
        inTemporaryProject(task.files, async (project) => {
          assert.notEqual(await findProblem(task, project, ''), '');
          await writeFiles(project, task.solution.files ?? {});
          assert.equal(await findProblem(task, project, task.solution.answer ?? ''), '');
        }),
      ),
    ),
  );
});

const greet = tasks.find(({ name }) => name === 'create-file')!;
const scripted = (...script: (ReplyBlock | Error)[]): Model => ({
  async send() {
    const next = script.shift()!;
    if (next instanceof Error) throw next;
    const stop_reason = next.type === 'tool_use' ? 'tool_use' : 'end_turn';
    return { role: 'assistant', content: [next], stop_reason, usage: { input_tokens: 1, output_tokens: 1 } };
  },
});
const run = (model: Model) => runTask(greet, { model, contextWindow: 1000 });

test('runs the real agent and counts its work', options, async () => {
  const command = `echo 'export const greet = (name) => "Hello, " + name + "!";' > src/greet.js`;
  const { passed, requests, tools } = await run(
    scripted({ type: 'tool_use', id: 'a', name: 'bash', input: { command } }, { type: 'text', text: 'Done' }),
  );
  assert.deepEqual({ passed, requests, tools }, { passed: true, requests: 2, tools: ['bash'] });
});

test('saying "done" without doing it fails', options, async () => {
  const { passed, reason } = await run(scripted({ type: 'text', text: 'Done' }));
  assert.equal(passed, false);
  assert.match(reason, /^expected "Hello, Ada!", got "Error \[ERR_MODULE_NOT_FOUND\]: Cannot find module/);
});

test('stops when the model cannot be reached, instead of counting a failure', async () => {
  await assert.rejects(run(scripted(new Error('Cannot reach ollama.'))), /Cannot reach/);
});
