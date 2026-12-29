import { parseJson } from '../shared/utils/json.ts';

export async function* readEvents(body: ReadableStream<Uint8Array>): AsyncGenerator<any> {
  const decoder = new TextDecoder();
  let unfinished = '';

  for await (const chunk of body) {
    const lines = (unfinished + decoder.decode(chunk, { stream: true })).split('\n');
    unfinished = lines.pop() ?? '';

    for (const line of lines) {
      const event = line.startsWith('data:') ? parseJson(line.slice('data:'.length)) : undefined;
      if (event) yield event;
    }
  }
}
