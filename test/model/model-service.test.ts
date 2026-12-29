import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ModelService, textOf } from '../../src/model/model-service.ts';
import { Provider, getProviderConfig } from '../../src/model/providers.ts';
import type { Message, Reply } from '../../src/model/types.ts';
import { Approval } from '../../src/permissions/permissions.ts';
import type { LogEntry } from '../../src/shared/utils/log.ts';

const openrouter = getProviderConfig(Provider.OPENROUTER);
const ollama = getProviderConfig(Provider.OLLAMA);

const reply: Reply = {
  role: 'assistant',
  content: [
    { type: 'thinking', thinking: '', signature: 'abc' },
    { type: 'text', text: 'Hello!' },
  ],
  stop_reason: 'end_turn',
  usage: { input_tokens: 5, output_tokens: 3 },
};

type Call = { url: string; headers: Headers; body: any };

function fakeFetch(status: number, body: unknown) {
  const calls: Call[] = [];
  const fetch: typeof globalThis.fetch = async (url, options) => {
    calls.push({
      url: String(url),
      headers: new Headers(options?.headers),
      body: JSON.parse(String(options?.body)),
    });
    const text = typeof body === 'string' ? body : JSON.stringify(body);
    return new Response(text, { status });
  };
  return { fetch, calls };
}

const messages: Message[] = [{ role: 'user', content: 'Hi' }];

test('sends the messages and returns the whole reply', async () => {
  const { fetch, calls } = fakeFetch(200, reply);
  const model = new ModelService({ config: openrouter, apiKey: 'secret', fetch });

  assert.deepEqual(await model.send(messages), reply);
  assert.equal(calls.length, 1);
  assert.equal(calls[0]?.headers.get('authorization'), 'Bearer secret');
  assert.deepEqual(calls[0]?.body.messages, messages);
});

test('turns an API error into a readable exception', async () => {
  const { fetch } = fakeFetch(401, {
    type: 'error',
    error: { type: 'authentication_error', message: 'invalid x-api-key' },
  });
  const model = new ModelService({ config: openrouter, apiKey: 'wrong', fetch });

  await assert.rejects(model.send(messages), /401 authentication_error: invalid x-api-key/);
});

test('survives an error body that is not JSON', async () => {
  const { fetch } = fakeFetch(502, '<html>Bad gateway</html>');
  const model = new ModelService({ config: openrouter, apiKey: 'secret', fetch });

  await assert.rejects(model.send(messages), /502.*Bad gateway/);
});

test('logs the request and response but never the key', async () => {
  const { fetch } = fakeFetch(200, reply);
  const entries: LogEntry[] = [];
  const model = new ModelService({ config: openrouter, apiKey: 'secret', fetch, log: (entry) => entries.push(entry) });

  await model.send(messages);

  assert.deepEqual(entries.map((entry) => entry.kind), ['request', 'response']);
  assert.ok(!JSON.stringify(entries).includes('secret'));
});

test('refuses to start without a key when the provider needs one', () => {
  assert.throws(() => new ModelService({ config: openrouter }), /OPENROUTER_API_KEY/);
});

test('sends no key to a provider that does not need one', async () => {
  const { fetch, calls } = fakeFetch(200, reply);
  await new ModelService({ config: ollama, apiKey: 'secret', fetch }).send(messages);

  assert.equal(calls[0]?.url, ollama.url);
  assert.equal(calls[0]?.headers.has('authorization'), false);
  assert.ok(!JSON.stringify(calls[0]?.body).includes('secret'));
});

test('explains what to do when the provider cannot be reached', async () => {
  const fetch = async () => {
    throw new TypeError('fetch failed');
  };
  await assert.rejects(new ModelService({ config: ollama, fetch }).send(messages), /Cannot reach ollama.*ollama serve/);
});

test('textOf keeps only the text blocks', () => {
  assert.equal(textOf(reply), 'Hello!');
});

test('describes the tools to the model, without their code', async () => {
  const { fetch, calls } = fakeFetch(200, reply);
  const description = { name: 'noop', description: 'Does nothing', input_schema: { type: 'object' } };
  await new ModelService({ config: ollama, fetch }).send(messages, [{ ...description, approval: Approval.NOT_NEEDED, run: async () => '' }]);

  assert.deepEqual(calls[0]?.body.tools, [description]);
});
