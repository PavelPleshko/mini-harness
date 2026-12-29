import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Conversation } from '../src/conversation.ts';
import type { Message, Model, Reply } from '../src/types.ts';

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

// A model that plays back a script and records what it was sent each time.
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
  const conversation = new Conversation(model);

  await conversation.ask('My name is Sam');
  await conversation.ask('What is my name?');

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

  assert.deepEqual(await new Conversation(model).ask('Hi'), reply);
});

test('forgets a turn that failed, so the next one is still valid', async () => {
  const { model, sent } = scriptedModel([new Error('busy'), replyWith('Hello')]);
  const conversation = new Conversation(model);

  await assert.rejects(conversation.ask('first try'), /busy/);
  await conversation.ask('second try');

  assert.deepEqual(sent[1], [{ role: 'user', content: 'second try' }]);
});
