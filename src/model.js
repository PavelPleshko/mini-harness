// The only file that knows which model provider we talk to.
// Both providers accept the Anthropic Messages format, so only these settings differ.

const PROVIDERS = {
  ollama: {
    url: 'http://localhost:11434/v1/messages',
    model: 'qwen3.5:9b',
    needsKey: false,
    hint: 'Is it running? Start it with "ollama serve".',
  },
  openrouter: {
    url: 'https://openrouter.ai/api/v1/messages',
    model: 'recursive/flint-v1.1:free',
    needsKey: true,
    hint: 'Check your internet connection.',
  },
};
const MAX_TOKENS = 16000;

export class ModelService {
  // "#" makes a field private: code outside this class cannot read the key.
  #provider;
  #settings;
  #apiKey;
  #fetch;
  #log;

  constructor({ provider = 'ollama', apiKey, fetch = globalThis.fetch, log = () => {} } = {}) {
    const settings = PROVIDERS[provider];
    if (!settings) {
      throw new Error(`Unknown provider "${provider}". Use one of: ${Object.keys(PROVIDERS).join(', ')}`);
    }
    if (settings.needsKey && !apiKey) {
      throw new Error('OPENROUTER_API_KEY is not set. Copy .env.example to .env and add your key.');
    }
    this.#provider = provider;
    this.#settings = settings;
    this.#apiKey = apiKey;
    this.#fetch = fetch;
    this.#log = log;
  }

  // Takes the conversation so far, returns the model's next message.
  async send(messages) {
    const body = { model: this.#settings.model, max_tokens: MAX_TOKENS, messages };
    this.#log({ kind: 'request', body });

    const response = await this.#post(body);

    // Read as text first: a proxy or gateway may answer with HTML, not JSON.
    const text = await response.text();
    const data = parseJson(text);
    this.#log({ kind: 'response', status: response.status, body: data ?? text });

    // fetch only throws when the network fails. A 401 or 500 is a normal response.
    if (!response.ok) {
      const reason = data?.error ? `${data.error.type}: ${data.error.message}` : text.slice(0, 200);
      throw new Error(`Model API error ${response.status} ${reason}`);
    }
    if (!data) throw new Error('Model API returned a reply that is not JSON');
    return data;
  }

  async #post(body) {
    const { url, needsKey, hint } = this.#settings;
    const headers = { 'content-type': 'application/json' };
    if (needsKey) headers.authorization = `Bearer ${this.#apiKey}`;

    try {
      return await this.#fetch(url, { method: 'POST', headers, body: JSON.stringify(body) });
    } catch (cause) {
      throw new Error(`Cannot reach ${this.#provider}. ${hint}`, { cause });
    }
  }
}

// A reply is a list of blocks (text, thinking, later tool calls), not one string.
export function textOf(reply) {
  return reply.content
    .filter((block) => block.type === 'text')
    .map((block) => block.text)
    .join('');
}

function parseJson(text) {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}
