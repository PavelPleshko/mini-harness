import type { Tool } from '../tools/types.ts';

export type TextBlock = { type: 'text'; text: string };
export type ThinkingBlock = { type: 'thinking'; thinking: string; signature?: string };

export type ToolUseBlock = { type: 'tool_use'; id: string; name: string; input: unknown };

export type ToolResultBlock = {
  type: 'tool_result';
  tool_use_id: string;
  content: string;
  is_error?: true;
};

export type ReplyBlock = TextBlock | ThinkingBlock | ToolUseBlock;

export type Message =
  | { role: 'user'; content: string | ToolResultBlock[] }
  | { role: 'assistant'; content: ReplyBlock[] };

export type Reply = {
  role: 'assistant';
  content: ReplyBlock[];
  stop_reason: string;
  usage: { input_tokens: number; output_tokens: number };
};

export type SendOptions = {
  signal?: AbortSignal | undefined;
  onText?: (text: string) => void;
};

export interface Model {
  send(messages: Message[], tools?: Tool[], options?: SendOptions): Promise<Reply>;
}
