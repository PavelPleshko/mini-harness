// The shape of a conversation, as the Anthropic Messages format defines it.

export type TextBlock = { type: 'text'; text: string };
export type ThinkingBlock = { type: 'thinking'; thinking: string; signature?: string };

// "Please run this tool." The input was written by the model, so its type is unknown.
export type ToolUseBlock = { type: 'tool_use'; id: string; name: string; input: unknown };

// Our answer to a ToolUseBlock. The ids match, so the model knows which call it is for.
export type ToolResultBlock = {
  type: 'tool_result';
  tool_use_id: string;
  content: string;
  is_error?: true;
};

// Checking block.type tells TypeScript which kind of block it is.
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

// What the model sees is the name, description and input_schema. Only we see run().
export interface Tool {
  name: string;
  description: string;
  input_schema: object;
  run(input: unknown): Promise<string>;
}

// Anything that can answer a conversation: the real service, or a fake one in tests.
export interface Model {
  send(messages: Message[], tools?: Tool[]): Promise<Reply>;
}

export type LogEntry =
  | { kind: 'request'; body: unknown }
  | { kind: 'response'; status: number; body: unknown };

export type Log = (entry: LogEntry) => void;
