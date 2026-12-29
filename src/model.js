// Sends conversations to a model. Which model, and where, comes from providers.js.

const MAX_TOKENS = 16000;

export class ModelService {
  // "#" makes a field private: code outside this class cannot read the key.
  #config;
  #apiKey;
  #fetch;
  #log;

  constructor({ config, apiKey, fetch = globalThis.fetch, log = () => {} }) {
    if (config.apiKeyName && !apiKey) {
      throw new Error(`${config.apiKeyName} is not set. Copy .env.example to .env and add your key.`);
    }
    this.#config = config;
    this.#apiKey = apiKey;
    this.#fetch = fetch;
    this.#log = log;
  }

  // Takes the conversation so far, returns the model's next message.
  async send(messages) {
    const body = { model: this.#config.model, max_tokens: MAX_TOKENS, messages };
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
    const { name, url, apiKeyName, hint } = this.#config;
    const headers = { 'content-type': 'application/json' };
    if (apiKeyName) headers.authorization = `Bearer ${this.#apiKey}`;

    try {
      return await this.#fetch(url, { method: 'POST', headers, body: JSON.stringify(body) });
    } catch (cause) {
      throw new Error(`Cannot reach ${name}. ${hint}`, { cause });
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
