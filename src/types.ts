// The shape of a conversation, as the Anthropic Messages format defines it.

export type TextBlock = { type: 'text'; text: string };
export type ThinkingBlock = { type: 'thinking'; thinking: string; signature?: string };

// Checking block.type tells TypeScript which kind of block it is.
export type ContentBlock = TextBlock | ThinkingBlock;

export type Message = {
  role: 'user' | 'assistant';
  content: string | ContentBlock[];
};

export type Reply = {
  role: 'assistant';
  content: ContentBlock[];
  stop_reason: string;
  usage: { input_tokens: number; output_tokens: number };
};

export type LogEntry =
  | { kind: 'request'; body: unknown }
  | { kind: 'response'; status: number; body: unknown };

export type Log = (entry: LogEntry) => void;

// Anything that can answer a conversation: the real service, or a fake one in tests.
export interface Model {
  send(messages: Message[]): Promise<Reply>;
}
