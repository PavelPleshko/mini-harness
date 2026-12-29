import { setTimeout as sleep } from 'node:timers/promises';
import { parseJson } from '../shared/utils/json.ts';
import type { Log } from '../shared/utils/log.ts';
import type { Tool } from '../tools/types.ts';
import { buildReply } from './build-reply.ts';
import type { ProviderConfig } from './providers.ts';
import { readEvents } from './read-events.ts';
import { SilenceLimit } from './silence-limit.ts';
import type { Message, Model, Reply, SendOptions } from './types.ts';

const MAX_TOKENS = 16000;
const MAX_TRIES = 3;
const MAX_WAIT_MS = 30_000;
const MAX_SILENCE_MS = 240_000;
const BUSY_STATUSES = [429, 500, 502, 503, 504, 529];

type ModelServiceOptions = {
  config: ProviderConfig;
  apiKey?: string | undefined;
  fetch?: typeof globalThis.fetch;
  log?: Log;
  retryDelayMs?: number;
  maxSilenceMs?: number;
  onRetry?: (waitMs: number) => void;
};

export class ModelService implements Model {
  #config: ProviderConfig;
  #apiKey: string | undefined;
  #fetch: typeof globalThis.fetch;
  #log: Log;
  #retryDelayMs: number;
  #maxSilenceMs: number;
  #onRetry: (waitMs: number) => void;

  constructor(options: ModelServiceOptions) {
    const { config, apiKey, fetch = globalThis.fetch, log = () => {} } = options;
    const { retryDelayMs = 1000, maxSilenceMs = MAX_SILENCE_MS, onRetry = () => {} } = options;
    if (config.apiKeyName && !apiKey) {
      throw new Error(`${config.apiKeyName} is not set. Copy .env.example to .env and add your key.`);
    }
    this.#config = config;
    this.#apiKey = apiKey;
    this.#fetch = fetch;
    this.#log = log;
    this.#retryDelayMs = retryDelayMs;
    this.#maxSilenceMs = maxSilenceMs;
    this.#onRetry = onRetry;
  }

  async send(messages: Message[], tools: Tool[] = [], options: SendOptions = {}): Promise<Reply> {
    const { system, signal, onText = () => {} } = options;
    const body = {
      model: this.#config.model,
      max_tokens: MAX_TOKENS,
      stream: true,
      system,
      messages,
      tools: tools.map(({ name, description, input_schema }) => ({ name, description, input_schema })),
    };
    this.#log({ kind: 'request', body });

    const silence = new SilenceLimit(this.#maxSilenceMs, this.#config.name, signal);
    try {
      const response = await this.#postUntilAccepted(body, silence);
      const reply = await buildReply(silence.watch(readEvents(response.body!)), onText);
      this.#log({ kind: 'response', status: response.status, body: reply });
      return reply;
    } finally {
      silence.stop();
    }
  }

  async #postUntilAccepted(body: object, silence: SilenceLimit): Promise<Response> {
    const { signal } = silence;
    for (let attempt = 1; ; attempt++) {
      silence.restart();
      const response = await this.#post(body, signal);
      if (response.ok) return response;

      const text = await response.text();
      const data = parseJson(text);
      this.#log({ kind: 'response', status: response.status, body: data ?? text });

      const waitMs = this.#waitBeforeRetry(response, attempt);
      if (!BUSY_STATUSES.includes(response.status) || attempt === MAX_TRIES || waitMs > MAX_WAIT_MS) {
        const reason = data?.error ? `${data.error.type}: ${data.error.message}` : text.slice(0, 200);
        throw new Error(`Model API error ${response.status} ${reason}`);
      }
      silence.stop();
      this.#onRetry(waitMs);
      await sleep(waitMs, undefined, { signal }).catch(() => signal.throwIfAborted());
    }
  }

  #waitBeforeRetry(response: Response, attempt: number): number {
    const serverAsksFor = Number(response.headers.get('retry-after')) * 1000;
    return serverAsksFor || this.#retryDelayMs * 2 ** (attempt - 1);
  }

  async #post(body: object, signal: AbortSignal): Promise<Response> {
    const { name, url, apiKeyName, hint } = this.#config;
    const headers: Record<string, string> = { 'content-type': 'application/json' };
    if (apiKeyName) headers.authorization = `Bearer ${this.#apiKey}`;

    try {
      return await this.#fetch(url, {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
        signal,
      });
    } catch (cause) {
      signal.throwIfAborted();
      throw new Error(`Cannot reach ${name}. ${hint}`, { cause });
    }
  }
}
