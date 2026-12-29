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

export function createModel({
  provider = 'ollama',
  apiKey,
  fetch = globalThis.fetch,
  log = () => {},
} = {}) {
  const settings = PROVIDERS[provider];
  if (!settings) {
    throw new Error(`Unknown provider "${provider}". Use one of: ${Object.keys(PROVIDERS).join(', ')}`);
  }
  if (settings.needsKey && !apiKey) {
    throw new Error('OPENROUTER_API_KEY is not set. Copy .env.example to .env and add your key.');
  }

  // Takes the conversation so far, returns the model's next message.
  async function send(messages) {
    const body = { model: settings.model, max_tokens: MAX_TOKENS, messages };
    log({ kind: 'request', body });

    const headers = { 'content-type': 'application/json' };
    if (settings.needsKey) headers.authorization = `Bearer ${apiKey}`;

    let response;
    try {
      response = await fetch(settings.url, { method: 'POST', headers, body: JSON.stringify(body) });
    } catch (cause) {
      throw new Error(`Cannot reach ${provider}. ${settings.hint}`, { cause });
    }

    // Read as text first: a proxy or gateway may answer with HTML, not JSON.
    const text = await response.text();
    const data = parseJson(text);
    log({ kind: 'response', status: response.status, body: data ?? text });

    // fetch only throws when the network fails. A 401 or 500 is a normal response.
    if (!response.ok) {
      const reason = data?.error ? `${data.error.type}: ${data.error.message}` : text.slice(0, 200);
      throw new Error(`Model API error ${response.status} ${reason}`);
    }
    if (!data) throw new Error('Model API returned a reply that is not JSON');
    return data;
  }

  return { send };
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
