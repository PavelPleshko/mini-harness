// The agent loop: ask the model, run the tools it wants, tell it the results, repeat.

import type { Message, Model, Reply, ToolResultBlock, ToolUseBlock } from '../model/types.ts';
import type { Tool } from '../tools/types.ts';

type AgentOptions = {
  tools?: Tool[];
  maxRequests?: number;
  onToolCall?: (call: ToolUseBlock) => void;
};

export class Agent {
  #model: Model;
  #tools: Tool[];
  #maxRequests: number;
  #onToolCall: (call: ToolUseBlock) => void;
  #messages: Message[] = [];

  constructor(model: Model, { tools = [], maxRequests = 20, onToolCall = () => {} }: AgentOptions = {}) {
    this.#model = model;
    this.#tools = tools;
    this.#maxRequests = maxRequests;
    this.#onToolCall = onToolCall;
  }

  // One question may take many requests. The model decides when it is finished.
  async ask(text: string): Promise<Reply> {
    const messages: Message[] = [...this.#messages, { role: 'user', content: text }];

    for (let request = 1; request <= this.#maxRequests; request++) {
      const reply = await this.#model.send(messages, this.#tools);
      messages.push({ role: 'assistant', content: reply.content });

      const calls = reply.content.filter((block) => block.type === 'tool_use');
      if (calls.length === 0) {
        this.#messages = messages; // saved only when the whole turn worked
        return reply;
      }
      if (reply.stop_reason !== 'tool_use') {
        throw new Error(`The reply was cut off during a tool call (${reply.stop_reason})`);
      }

      const results: ToolResultBlock[] = [];
      for (const call of calls) results.push(await this.#runTool(call));
      messages.push({ role: 'user', content: results });
    }
    throw new Error(`Stopped: no final answer after ${this.#maxRequests} requests`);
  }

  // A failing tool must not crash the agent. The model reads the error and can try again.
  async #runTool(call: ToolUseBlock): Promise<ToolResultBlock> {
    this.#onToolCall(call);
    const result = { type: 'tool_result', tool_use_id: call.id } as const;
    try {
      const tool = this.#tools.find((candidate) => candidate.name === call.name);
      if (!tool) throw new Error(`Unknown tool "${call.name}"`);
      return { ...result, content: await tool.run(call.input) };
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      return { ...result, content: reason, is_error: true };
    }
  }
}
