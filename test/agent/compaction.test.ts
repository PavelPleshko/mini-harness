import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Agent } from '../../src/agent/agent.ts';
import type { Message, Model, Reply, ReplyBlock } from '../../src/model/types.ts';
import { Approval } from '../../src/permissions/permissions.ts';
import { Session } from '../../src/sessions/session.ts';
import { defineTool } from '../../src/tools/define-tool.ts';

const look = defineTool({
  name: 'look',
  description: 'Looks',
  params: {},
  approval: Approval.NOT_NEEDED,
  run: async () => 'seen',
});
const lookCall: ReplyBlock = { type: 'tool_use', id: 'a', name: 'look', input: {} };
const text = (value: string): ReplyBlock => ({ type: 'text', text: value });

const reply = (tokens: number, ...content: ReplyBlock[]): Reply => ({
  role: 'assistant',
  content,
  stop_reason: content.some((block) => block.type === 'tool_use') ? 'tool_use' : 'end_turn',
  usage: { input_tokens: tokens, output_tokens: 0 },
});

function setUp(script: (Reply | Error)[], messages: Message[] = []) {
  const sent: { messages: Message[]; tools: number }[] = [];
  const model: Model = {
    async send(messages, tools = []) {
      sent.push({ messages: structuredClone(messages), tools: tools.length });
      const next = script.shift()!;
      if (next instanceof Error) throw next;
      return next;
    },
  };
  const session = new Session(messages);
  const summaries: string[] = [];
  const agent = new Agent(model, {
    project: '/project',
    tools: [look],
    session,
    contextWindow: 1000,
    onSummary: (summary) => summaries.push(summary),
  });
  return { agent, sent, session, summaries };
}

const last = (messages: Message[]) => String(messages.at(-1)?.content);

test('does not summarize while there is room', async () => {
  const { agent, sent, summaries } = setUp([reply(300, text('one')), reply(400, text('two'))]);
  await agent.ask('first');
  await agent.ask('second');
  assert.equal(sent.length, 2);
  assert.deepEqual(summaries, []);
});

test('summarizes before the next question when the context is nearly full', async () => {
  const { agent, sent, session, summaries } = setUp([
    reply(800, text('one')),
    reply(800, text('We did one.')),
    reply(50, text('two')),
  ]);
  await agent.ask('first');
  await agent.ask('second, exactly');

  assert.deepEqual(summaries, ['We did one.']);
  assert.match(last(sent[1]!.messages), /summary/i);
  assert.equal(sent[2]!.messages.length, 1);
  assert.match(last(sent[2]!.messages), /We did one\.[^]*second, exactly/);
  assert.equal(session.messages.length, 2);
});

test('summarizes in the middle of a long turn and keeps the request word for word', async () => {
  const { agent, sent } = setUp([
    reply(800, lookCall),
    reply(800, text('Looked once.')),
    reply(50, text('done')),
  ]);
  await agent.ask('the exact request');
  assert.match(last(sent[2]!.messages), /Looked once\.[^]*the exact request/);
});

test('counts text that was added since the last reply', async () => {
  const { agent, summaries } = setUp([reply(300, text('one')), reply(300, text('Short.')), reply(50, text('two'))]);
  await agent.ask('first');
  await agent.ask('long '.repeat(400));
  assert.equal(summaries.length, 1);
});

test('counts a resumed conversation', async () => {
  const old: Message[] = [
    { role: 'user', content: 'x'.repeat(4000) },
    { role: 'assistant', content: [text('ok')] },
  ];
  const { agent, summaries } = setUp([reply(900, text('Many x.')), reply(50, text('hi'))], old);
  await agent.ask('hello');
  assert.deepEqual(summaries, ['Many x.']);
});

test('tries again without tools when the model calls a tool instead of summarizing', async () => {
  const { agent, sent, summaries } = setUp([
    reply(100, text('one')),
    reply(100, lookCall),
    reply(100, text('We did one.')),
  ]);
  await agent.ask('first');
  await agent.summarize();
  assert.deepEqual(sent.map((request) => request.tools), [1, 1, 0]);
  assert.deepEqual(summaries, ['We did one.']);
});

test('loses nothing when summarizing fails', async () => {
  const { agent, session } = setUp([reply(800, text('one')), new Error('busy')]);
  await agent.ask('first');
  const before = structuredClone(session.messages);
  await assert.rejects(agent.ask('second'), /busy/);
  assert.deepEqual(session.messages, before);
});

test('has nothing to summarize in a new chat', async () => {
  const { agent, sent } = setUp([]);
  await agent.summarize();
  assert.equal(sent.length, 0);
});
