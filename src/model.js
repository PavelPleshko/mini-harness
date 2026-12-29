// The only file that knows which model provider we talk to.
// OpenRouter serves many models and accepts the Anthropic Messages format.

const URL = 'https://openrouter.ai/api/v1/messages';
const MODEL = 'recursive/flint-v1.1:free';
const MAX_TOKENS = 16000;

export function createModel({ apiKey, fetch = globalThis.fetch, log = () => {} }) {
  if (!apiKey) {
    throw new Error('OPENROUTER_API_KEY is not set. Copy .env.example to .env and add your key.');
  }

  // Takes the conversation so far, returns the model's next message.
  async function send(messages) {
    const body = { model: MODEL, max_tokens: MAX_TOKENS, messages };
    log({ kind: 'request', body });

    const response = await fetch(URL, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify(body),
    });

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
