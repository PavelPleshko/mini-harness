import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Agent } from '../../src/agent/agent.ts';
import type { Message, Model, Reply } from '../../src/model/types.ts';
import { Answer, Approval, Permissions } from '../../src/permissions/permissions.ts';
import { defineTool } from '../../src/tools/define-tool.ts';

const project = '/project';

function replyWith(text: string): Reply {
  return {
    role: 'assistant',
    content: [
      { type: 'thinking', thinking: 'hmm' },
      { type: 'text', text },
    ],
    stop_reason: 'end_turn',
    usage: { input_tokens: 1, output_tokens: 1 },
  };
}

function callTools(...calls: [string, string, unknown][]): Reply {
  return {
    ...replyWith(''),
    content: calls.map(([id, name, input]) => ({ type: 'tool_use', id, name, input })),
    stop_reason: 'tool_use',
  };
}

const shout = defineTool({
  name: 'shout',
  description: 'Upper-cases text',
  params: { text: { type: 'string', description: 'What to shout' } },
  approval: Approval.NOT_NEEDED,
  run: async ({ text }) => text.toUpperCase(),
});

function scriptedModel(script: (Reply | Error)[]) {
  const sent: Message[][] = [];
  const model: Model = {
    async send(messages) {
      sent.push(structuredClone(messages));
      const next = script.shift();
      if (!next) throw new Error('The script has run out of replies');
      if (next instanceof Error) throw next;
      return next;
    },
  };
  return { model, sent };
}

test('sends the whole conversation every turn', async () => {
  const first = replyWith('Hi Sam');
  const { model, sent } = scriptedModel([first, replyWith('Sam')]);
  const agent = new Agent(model, { project });

  await agent.ask('My name is Sam');
  await agent.ask('What is my name?');

  assert.deepEqual(sent[0], [{ role: 'user', content: 'My name is Sam' }]);
  assert.deepEqual(sent[1], [
    { role: 'user', content: 'My name is Sam' },
    { role: 'assistant', content: first.content },
    { role: 'user', content: 'What is my name?' },
  ]);
});

test('returns the reply', async () => {
  const reply = replyWith('Hello');
  const { model } = scriptedModel([reply]);

  assert.deepEqual(await new Agent(model, { project }).ask('Hi'), reply);
});

test('forgets a turn that failed, so the next one is still valid', async () => {
  const { model, sent } = scriptedModel([new Error('busy'), replyWith('Hello')]);
  const agent = new Agent(model, { project });

  await assert.rejects(agent.ask('first try'), /busy/);
  await agent.ask('second try');

  assert.deepEqual(sent[1], [{ role: 'user', content: 'second try' }]);
});

test('runs the tool, sends back the result, and returns the final answer', async () => {
  const request = callTools(['call_1', 'shout', { text: 'hi' }]);
  const answer = replyWith('It says HI');
  const { model, sent } = scriptedModel([request, answer]);

  assert.deepEqual(await new Agent(model, { project, tools: [shout] }).ask('Shout hi'), answer);
  assert.deepEqual(sent[1], [
    { role: 'user', content: 'Shout hi' },
    { role: 'assistant', content: request.content },
    { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'call_1', content: 'HI' }] },
  ]);
});

test('answers several tool calls in one message', async () => {
  const { model, sent } = scriptedModel([
    callTools(['a', 'shout', { text: 'one' }], ['b', 'shout', { text: 'two' }]),
    replyWith('done'),
  ]);
  await new Agent(model, { project, tools: [shout] }).ask('go');

  assert.deepEqual(sent[1]?.at(-1)?.content, [
    { type: 'tool_result', tool_use_id: 'a', content: 'ONE' },
    { type: 'tool_result', tool_use_id: 'b', content: 'TWO' },
  ]);
});

test('tells the model when a tool fails or does not exist', async () => {
  const { model, sent } = scriptedModel([
    callTools(['a', 'shout', {}], ['b', 'fly', {}]),
    replyWith('sorry'),
  ]);
  await new Agent(model, { project, tools: [shout] }).ask('go');

  assert.deepEqual(sent[1]?.at(-1)?.content, [
    { type: 'tool_result', tool_use_id: 'a', content: '"text" must be a string', is_error: true },
    { type: 'tool_result', tool_use_id: 'b', content: 'Unknown tool "fly"', is_error: true },
  ]);
});

test('stops a model that never finishes', async () => {
  const forever = Array.from({ length: 5 }, () => callTools(['a', 'shout', { text: 'x' }]));
  const { model, sent } = scriptedModel(forever);

  await assert.rejects(new Agent(model, { project, tools: [shout], maxRequests: 3 }).ask('go'), /after 3 requests/);
  assert.equal(sent.length, 3);
});

test('does not run a tool call that was cut off', async () => {
  const cutOff: Reply = { ...callTools(['a', 'shout', { text: 'x' }]), stop_reason: 'max_tokens' };
  const { model, sent } = scriptedModel([cutOff]);

  await assert.rejects(new Agent(model, { project, tools: [shout] }).ask('go'), /max_tokens/);
  assert.equal(sent.length, 1);
});

test('runs a risky tool only when the user approves', async () => {
  for (const answer of [Answer.YES, Answer.NO]) {
    let ran = false;
    const erase = defineTool({
      name: 'erase',
      description: 'Erases everything',
      params: {},
      approval: Approval.PER_TOOL,
      run: async () => {
        ran = true;
        return 'erased';
      },
    });
    const { model, sent } = scriptedModel([callTools(['a', 'erase', {}]), replyWith('ok')]);
    const permissions = new Permissions(async () => answer);
    await new Agent(model, { project, tools: [erase], permissions }).ask('go');

    assert.equal(ran, answer === Answer.YES);
    const expected = ran
      ? { content: 'erased' }
      : { content: 'The user declined this tool call', is_error: true };
    assert.deepEqual(sent[1]?.at(-1)?.content, [{ type: 'tool_result', tool_use_id: 'a', ...expected }]);
  }
});

test('declines risky tools when nobody can be asked', async () => {
  const risky = { ...shout, approval: Approval.PER_TOOL };
  const { model, sent } = scriptedModel([callTools(['a', 'shout', { text: 'x' }]), replyWith('ok')]);
  await new Agent(model, { project, tools: [risky] }).ask('go');

  assert.match(JSON.stringify(sent[1]), /declined/);
});

test('shortens very long tool results', async () => {
  const text = 'x'.repeat(50_000);
  const { model, sent } = scriptedModel([callTools(['a', 'shout', { text }]), replyWith('ok')]);
  await new Agent(model, { project, tools: [shout] }).ask('go');

  const results = JSON.stringify(sent[1]?.at(-1)?.content);
  assert.ok(results.length < 21_000);
  assert.match(results, /30000 characters left out/);
});

test('cancelling during a tool keeps a valid history of what was done', async () => {
  const work = new AbortController();
  const cancel = defineTool({
    name: 'cancel',
    description: 'Cancels while running',
    params: {},
    approval: Approval.NOT_NEEDED,
    run: async () => {
      work.abort(new Error('Cancelled'));
      return 'half done';
    },
  });
  const request = callTools(['a', 'shout', { text: 'x' }], ['b', 'cancel', {}], ['c', 'shout', { text: 'y' }]);
  const { model, sent } = scriptedModel([request, replyWith('welcome back')]);
  const agent = new Agent(model, { project, tools: [shout, cancel] });

  await assert.rejects(agent.ask('go', work.signal), /Cancelled/);
  assert.equal(sent.length, 1);

  await agent.ask('carry on');
  const cancelled = { content: 'The user cancelled this', is_error: true };
  assert.deepEqual(sent[1], [
    { role: 'user', content: 'go' },
    { role: 'assistant', content: request.content },
    {
      role: 'user',
      content: [
        { type: 'tool_result', tool_use_id: 'a', content: 'X' },
        { type: 'tool_result', tool_use_id: 'b', content: 'half done' },
        { type: 'tool_result', tool_use_id: 'c', ...cancelled },
      ],
    },
    { role: 'user', content: 'carry on' },
  ]);
});

test('remembers finished tool calls when a later request fails', async () => {
  const request = callTools(['a', 'shout', { text: 'x' }]);
  const { model, sent } = scriptedModel([request, new Error('busy'), replyWith('ok')]);
  const agent = new Agent(model, { project, tools: [shout] });

  await assert.rejects(agent.ask('go'), /busy/);
  await agent.ask('try again');
  assert.equal(sent[2]?.length, 4);
});

test('sends the same system prompt with every request', async () => {
  const systems: (string | undefined)[] = [];
  const { model } = scriptedModel([callTools(['a', 'shout', { text: 'x' }]), replyWith('ok')]);
  const spy: Model = {
    send(messages, tools, options) {
      systems.push(options?.system);
      return model.send(messages, tools, options);
    },
  };
  await new Agent(spy, { project, tools: [shout], system: 'Be brief.' }).ask('go');

  assert.deepEqual(systems, ['Be brief.', 'Be brief.']);
});

test('announces every request', async () => {
  let requests = 0;
  const { model } = scriptedModel([callTools(['a', 'shout', { text: 'x' }]), replyWith('ok')]);
  await new Agent(model, { project, tools: [shout], onRequest: () => requests++ }).ask('go');

  assert.equal(requests, 2);
});

test('asks once more when the answer is empty', async () => {
  const { model, sent } = scriptedModel([{ ...replyWith(''), content: [] }, replyWith('Done')]);
  const reply = await new Agent(model, { project }).ask('go');
  assert.deepEqual(reply.content, replyWith('Done').content);
  assert.match(String(sent[1]?.at(-1)?.content), /empty/);
});

test('gives up after a second empty answer', async () => {
  const empty = { ...replyWith(''), content: [] };
  const { model } = scriptedModel([empty, empty]);
  assert.deepEqual((await new Agent(model, { project }).ask('go')).content, []);
});

test('tells the model what happened between questions', async () => {
  const { model, sent } = scriptedModel([replyWith('one'), replyWith('two')]);
  const agent = new Agent(model, { project });
  await agent.ask('first');
  agent.tell('The user undid your edit.');
  await agent.ask('second');
  assert.match(JSON.stringify(sent[1]), /undid your edit.*second/);
});

const sameCall = () => callTools(['a', 'shout', { text: 'hi' }]);

test('warns the model when it repeats itself, then stops and keeps the work', async () => {
  const { model, sent } = scriptedModel([...Array.from({ length: 5 }, sameCall), replyWith('Sorry')]);
  const agent = new Agent(model, { project, tools: [shout] });

  await assert.rejects(agent.ask('go'), /keeps repeating the same shout call.*go on/);
  assert.equal(sent.length, 5);
  assert.doesNotMatch(JSON.stringify(sent[2]), /exact call/);
  assert.match(JSON.stringify(sent[3]), /exact call/);

  await agent.ask('go on');
  const results = JSON.stringify(sent[5]).match(/"type":"tool_result"/g);
  assert.equal(results?.length, 5, 'every call has a result');
});

test('a new question starts counting again', async () => {
  const script = [sameCall(), sameCall(), replyWith('one'), sameCall(), sameCall(), replyWith('two')];
  const { model, sent } = scriptedModel(script);
  const agent = new Agent(model, { project, tools: [shout] });
  await agent.ask('first');
  await agent.ask('second');
  assert.doesNotMatch(JSON.stringify(sent), /exact call/);
});
