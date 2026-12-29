import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Agent } from '../../src/agent/agent.ts';
import type { Message, Model, Reply, ReplyBlock } from '../../src/model/types.ts';
import { Approval } from '../../src/permissions/permissions.ts';
import { defineTool } from '../../src/tools/define-tool.ts';
import { createTaskTool } from '../../src/tools/task.ts';

const tool = (name: string, approval: Approval) =>
  defineTool({ name, description: name, params: {}, approval, run: async () => `${name} result` });
const look = tool('look', Approval.NOT_NEEDED);
const change = tool('change', Approval.PER_TOOL);

const text = (value: string): ReplyBlock => ({ type: 'text', text: value });
const call = (name: string, input = {}): ReplyBlock => ({ type: 'tool_use', id: name, name, input });
const reply = (...content: ReplyBlock[]): Reply => ({
  role: 'assistant',
  content,
  stop_reason: content.some((block) => block.type === 'tool_use') ? 'tool_use' : 'end_turn',
  usage: { input_tokens: 10, output_tokens: 1 },
});

function setUp(script: Reply[]) {
  const sent: { messages: Message[]; tools: string[] }[] = [];
  const model: Model = {
    async send(messages, tools = [], options) {
      options?.signal?.throwIfAborted();
      sent.push({ messages: structuredClone([...messages]), tools: tools.map(({ name }) => name) });
      return script.shift()!;
    },
  };
  const finished: number[] = [];
  const task = createTaskTool({
    model,
    tools: [look, change],
    system: 'Rules.',
    onFinish: (tokens) => finished.push(tokens),
  });
  return { model, sent, task, finished };
}

test('the main agent sees only the answer, not the work', async () => {
  const { model, sent, task, finished } = setUp([
    reply(call('task', { prompt: 'Find it' })),
    reply(call('look')),
    reply(text('It is in a.js')),
    reply(text('Done')),
  ]);
  await new Agent(model, { project: '/project', tools: [look, change, task] }).ask('Where is it?');

  assert.deepEqual(sent[1]!.messages, [{ role: 'user', content: 'Find it' }]);
  const main = JSON.stringify(sent[3]!.messages);
  assert.match(main, /It is in a\.js/);
  assert.doesNotMatch(main, /look result/);
  assert.deepEqual(finished, [11]);
});

test('a subagent can only look, and cannot start subagents', async () => {
  const { sent, task } = setUp([reply(text('ok'))]);
  await task.run({ prompt: 'x' }, { project: '/project' });
  assert.deepEqual(sent[0]!.tools, ['look']);
});

test('fails when there is no complete answer', async () => {
  const run = (answer: Reply) => setUp([answer, answer]).task.run({ prompt: 'x' }, { project: '/project' });
  await assert.rejects(run(reply()), /no complete answer/);
  await assert.rejects(run({ ...reply(text('half')), stop_reason: 'max_tokens' }), /no complete answer/);
});

test('cancelling also stops the subagent', async () => {
  const { sent, task } = setUp([reply(text('ok'))]);
  const signal = AbortSignal.abort(new Error('Cancelled'));
  await assert.rejects(task.run({ prompt: 'x' }, { project: '/project', signal }), /Cancelled/);
  assert.equal(sent.length, 0);
});
