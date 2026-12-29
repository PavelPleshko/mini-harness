import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ModelService } from '../../src/model/model-service.ts';
import { Provider, getProviderConfig } from '../../src/model/providers.ts';
import type { Message } from '../../src/model/types.ts';
import { Approval } from '../../src/permissions/permissions.ts';
import type { LogEntry } from '../../src/shared/utils/log.ts';

const openrouter = getProviderConfig(Provider.OPENROUTER);
const ollama = getProviderConfig(Provider.OLLAMA);
const messages: Message[] = [{ role: 'user', content: 'Hi' }];

const start = { type: 'message_start', message: { usage: { input_tokens: 5, output_tokens: 0 } } };
const end = (stop_reason: string) => [
  { type: 'message_delta', delta: { stop_reason }, usage: { output_tokens: 3 } },
  { type: 'message_stop' },
];
const block = (index: number, content_block: object, ...deltas: object[]) => [
  { type: 'content_block_start', index, content_block },
  ...deltas.map((delta) => ({ type: 'content_block_delta', index, delta })),
  { type: 'content_block_stop', index },
];
const greeting = [
  start,
  ...block(0, { type: 'thinking', thinking: '' }, { type: 'thinking_delta', thinking: 'hmm' }, { type: 'signature_delta', signature: 'abc' }),
  ...block(1, { type: 'text', text: '' }, { type: 'text_delta', text: 'Hé' }, { type: 'text_delta', text: 'llo 👋' }),
  ...end('end_turn'),
];
const reply = {
  role: 'assistant',
  content: [
    { type: 'thinking', thinking: 'hmm', signature: 'abc' },
    { type: 'text', text: 'Héllo 👋' },
  ],
  stop_reason: 'end_turn',
  usage: { input_tokens: 5, output_tokens: 3 },
};

const events = (list: object[]) =>
  list.map((event) => `event: ${(event as any).type}\ndata: ${JSON.stringify(event)}\n\n`).join('');

function byteByByte(text: string) {
  const bytes = new TextEncoder().encode(text);
  return new ReadableStream<Uint8Array>({
    start(controller) {
      bytes.forEach((byte) => controller.enqueue(new Uint8Array([byte])));
      controller.close();
    },
  });
}

const ok = (list: object[]) => new Response(byteByByte(events(list)));
const failure = (status: number, type: string, headers = {}) =>
  new Response(JSON.stringify({ type: 'error', error: { type, message: 'sorry' } }), { status, headers });

type Call = { url: string; headers: Headers; body: any };

function fakeFetch(...responses: Response[]) {
  const calls: Call[] = [];
  const fetch: typeof globalThis.fetch = async (url, options) => {
    calls.push({
      url: String(url),
      headers: new Headers(options?.headers),
      body: JSON.parse(String(options?.body)),
    });
    return responses.shift() ?? failure(500, 'no_more_responses');
  };
  return { fetch, calls };
}

test('builds the whole reply from the stream', async () => {
  const { fetch, calls } = fakeFetch(ok(greeting));
  const model = new ModelService({ config: openrouter, apiKey: 'secret', fetch });

  assert.deepEqual(await model.send(messages), reply);
  assert.equal(calls[0]?.headers.get('authorization'), 'Bearer secret');
  assert.deepEqual(calls[0]?.body.messages, messages);
  assert.equal(calls[0]?.body.stream, true);
});

test('hands over text as it arrives, but not the thinking', async () => {
  const { fetch } = fakeFetch(ok(greeting));
  const pieces: string[] = [];
  await new ModelService({ config: ollama, fetch }).send(messages, [], { onText: (text) => pieces.push(text) });

  assert.deepEqual(pieces, ['Hé', 'llo 👋']);
});

test('puts tool input together from its pieces', async () => {
  const call = { type: 'tool_use', id: 'a', name: 'read_file', input: {} };
  const pieces = ['{"pa', 'th":"x', '.js"}'].map((partial_json) => ({ type: 'input_json_delta', partial_json }));
  const { fetch } = fakeFetch(ok([start, ...block(0, call, ...pieces), ...end('tool_use')]));

  const { content } = await new ModelService({ config: ollama, fetch }).send(messages);
  assert.deepEqual(content, [{ ...call, input: { path: 'x.js' } }]);
});

test('accepts tool input that arrives in one piece', async () => {
  const call = { type: 'tool_use', id: 'a', name: 'read_file', input: { path: 'x.js' } };
  const { fetch } = fakeFetch(ok([start, ...block(0, call), ...end('tool_use')]));

  assert.deepEqual((await new ModelService({ config: ollama, fetch }).send(messages)).content, [call]);
});

test('rejects a stream that breaks off or reports an error', async () => {
  const error = { type: 'error', error: { type: 'overloaded_error', message: 'too busy' } };
  const { fetch } = fakeFetch(ok(greeting.slice(0, 5)), ok([start, error]));
  const model = new ModelService({ config: ollama, fetch });

  await assert.rejects(model.send(messages), /ended early/);
  await assert.rejects(model.send(messages), /overloaded_error: too busy/);
});

test('tries again when the model is busy', async () => {
  const { fetch, calls } = fakeFetch(failure(429, 'rate_limit_error'), failure(529, 'overloaded_error'), ok(greeting));
  const waits: number[] = [];
  const model = new ModelService({ config: ollama, fetch, retryDelayMs: 1, onRetry: (ms) => waits.push(ms) });

  assert.deepEqual(await model.send(messages), reply);
  assert.equal(calls.length, 3);
  assert.deepEqual(waits, [1, 2]);
});

test('waits as long as the server asks, but not for minutes', async () => {
  const waits: number[] = [];
  const { fetch, calls } = fakeFetch(
    failure(429, 'rate_limit_error', { 'retry-after': '0.01' }),
    failure(429, 'rate_limit_error', { 'retry-after': '3600' }),
  );
  const model = new ModelService({ config: ollama, fetch, retryDelayMs: 1, onRetry: (ms) => waits.push(ms) });

  await assert.rejects(model.send(messages), /429/);
  assert.deepEqual(waits, [10]);
  assert.equal(calls.length, 2);
});

test('gives up after three tries, and never repeats a bad request', async () => {
  const busy = fakeFetch(...Array.from({ length: 5 }, () => failure(503, 'api_error')));
  await assert.rejects(new ModelService({ config: ollama, fetch: busy.fetch, retryDelayMs: 1 }).send(messages), /503/);
  assert.equal(busy.calls.length, 3);

  const bad = fakeFetch(failure(401, 'authentication_error'));
  await assert.rejects(
    new ModelService({ config: openrouter, apiKey: 'wrong', fetch: bad.fetch }).send(messages),
    /401 authentication_error: sorry/,
  );
  assert.equal(bad.calls.length, 1);
});

test('survives an error body that is not JSON', async () => {
  const { fetch } = fakeFetch(new Response('<html>Not here</html>', { status: 404 }));
  await assert.rejects(new ModelService({ config: ollama, fetch }).send(messages), /404.*Not here/);
});

test('can be cancelled while waiting to retry', async () => {
  const { fetch } = fakeFetch(failure(429, 'rate_limit_error'));
  const work = new AbortController();
  const model = new ModelService({
    config: ollama,
    fetch,
    retryDelayMs: 20_000,
    onRetry: () => work.abort(new Error('Cancelled')),
  });
  await assert.rejects(model.send(messages, [], { signal: work.signal }), /^Error: Cancelled$/);
});

test('logs the request and response but never the key', async () => {
  const { fetch } = fakeFetch(ok(greeting));
  const entries: LogEntry[] = [];
  const log = (entry: LogEntry) => entries.push(entry);
  await new ModelService({ config: openrouter, apiKey: 'secret', fetch, log }).send(messages);

  assert.deepEqual(entries.map((entry) => entry.kind), ['request', 'response']);
  assert.deepEqual(entries[1]?.body, reply);
  assert.ok(!JSON.stringify(entries).includes('secret'));
});

test('refuses to start without a key when the provider needs one', () => {
  assert.throws(() => new ModelService({ config: openrouter }), /OPENROUTER_API_KEY/);
});

test('sends no key to a provider that does not need one', async () => {
  const { fetch, calls } = fakeFetch(ok(greeting));
  await new ModelService({ config: ollama, apiKey: 'secret', fetch }).send(messages);

  assert.equal(calls[0]?.url, ollama.url);
  assert.equal(calls[0]?.headers.has('authorization'), false);
});

test('explains what to do when the provider cannot be reached', async () => {
  const fetch = async () => {
    throw new TypeError('fetch failed');
  };
  await assert.rejects(new ModelService({ config: ollama, fetch }).send(messages), /Cannot reach ollama.*ollama serve/);
});

test('describes the tools to the model, without their code', async () => {
  const { fetch, calls } = fakeFetch(ok(greeting));
  const description = { name: 'noop', description: 'Does nothing', input_schema: { type: 'object' } };
  const tool = { ...description, approval: Approval.NOT_NEEDED, run: async () => '' };
  await new ModelService({ config: ollama, fetch }).send(messages, [tool]);

  assert.deepEqual(calls[0]?.body.tools, [description]);
});

test('sends the system prompt separately from the messages', async () => {
  const { fetch, calls } = fakeFetch(ok(greeting));
  await new ModelService({ config: ollama, fetch }).send(messages, [], { system: 'Be brief.' });

  assert.equal(calls[0]?.body.system, 'Be brief.');
  assert.deepEqual(calls[0]?.body.messages, messages);
});

function slowFetch(gapMs: number, list: object[], { answers = true } = {}) {
  const fetch: typeof globalThis.fetch = async (_url, options) => {
    const signal = options!.signal!;
    if (!answers) return new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason)));
    const waiting = [...list];
    const body = new ReadableStream<Uint8Array>({
      start: (controller) => signal.addEventListener('abort', () => controller.error(signal.reason)),
      async pull(controller) {
        const next = waiting.shift();
        if (!next) return new Promise(() => {});
        await new Promise((resolve) => setTimeout(resolve, gapMs));
        if (!signal.aborted) controller.enqueue(new TextEncoder().encode(events([next])));
      },
    });
    return new Response(body);
  };
  return fetch;
}

test('stops waiting for a model that goes silent', { timeout: 5000 }, async () => {
  const send = (fetch: typeof globalThis.fetch) =>
    new ModelService({ config: ollama, fetch, maxSilenceMs: 100 }).send(messages);

  await assert.rejects(send(slowFetch(1, [], { answers: false })), /ollama sent nothing for 0.1 seconds/);
  await assert.rejects(send(slowFetch(1, greeting.slice(0, 5))), /ollama sent nothing for 0.1 seconds/);
});

test('waits for a slow model that keeps going', { timeout: 5000 }, async () => {
  const model = new ModelService({ config: ollama, fetch: slowFetch(40, greeting), maxSilenceMs: 300 });
  assert.deepEqual(await model.send(messages), reply);
});

test('waiting for a busy model does not count as silence', { timeout: 5000 }, async () => {
  const { fetch } = fakeFetch(failure(429, 'rate_limit_error'), ok(greeting));
  const model = new ModelService({ config: ollama, fetch, retryDelayMs: 150, maxSilenceMs: 100 });
  assert.deepEqual(await model.send(messages), reply);
});
