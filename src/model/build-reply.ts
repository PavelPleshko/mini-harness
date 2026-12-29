import { parseJson } from '../shared/utils/json.ts';
import type { Reply, Usage } from './types.ts';

export async function buildReply(events: AsyncIterable<any>, onText: (text: string) => void): Promise<Reply> {
  const blocks: any[] = [];
  const toolInputs: string[] = [];
  let usage: Usage = { input_tokens: 0, output_tokens: 0 };
  let stopReason = '';

  for await (const event of events) {
    switch (event.type) {
      case 'message_start':
        usage = { ...usage, ...event.message.usage };
        break;

      case 'content_block_start':
        blocks[event.index] = { ...event.content_block };
        toolInputs[event.index] = '';
        break;

      case 'content_block_delta': {
        const { index, delta } = event;
        const block = blocks[index];
        if (delta.type === 'text_delta') {
          block.text += delta.text;
          onText(delta.text);
        }
        if (delta.type === 'thinking_delta') block.thinking += delta.thinking;
        if (delta.type === 'signature_delta') block.signature = delta.signature;
        if (delta.type === 'input_json_delta') toolInputs[index] += delta.partial_json;
        break;
      }

      case 'content_block_stop':
        if (toolInputs[event.index]) blocks[event.index].input = parseJson(toolInputs[event.index]!) ?? {};
        break;

      case 'message_delta':
        stopReason = event.delta.stop_reason ?? stopReason;
        usage = { ...usage, ...event.usage };
        break;

      case 'message_stop':
        return { role: 'assistant', content: blocks, stop_reason: stopReason, usage };

      case 'error':
        throw new Error(`Model API error ${event.error.type}: ${event.error.message}`);
    }
  }
  throw new Error('The reply ended early');
}
