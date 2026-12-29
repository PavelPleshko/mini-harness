import type { Message, Model, Reply, ToolResultBlock, ToolUseBlock } from '../model/types.ts';
import { Permissions } from '../permissions/permissions.ts';
import { truncate } from '../shared/utils/truncate.ts';
import type { Tool } from '../tools/types.ts';

const MAX_RESULT_LENGTH = 20_000;

type AgentOptions = {
  project: string;
  tools?: Tool[];
  maxRequests?: number;
  onToolCall?: (call: ToolUseBlock) => void;
  permissions?: Permissions;
};

export class Agent {
  #model: Model;
  #project: string;
  #tools: Tool[];
  #maxRequests: number;
  #onToolCall: (call: ToolUseBlock) => void;
  #permissions: Permissions;
  #messages: Message[] = [];

  constructor(model: Model, options: AgentOptions) {
    const { project, tools = [], maxRequests = 20 } = options;
    const { onToolCall = () => {}, permissions = new Permissions() } = options;
    this.#model = model;
    this.#project = project;
    this.#tools = tools;
    this.#maxRequests = maxRequests;
    this.#onToolCall = onToolCall;
    this.#permissions = permissions;
  }

  async ask(text: string): Promise<Reply> {
    const messages: Message[] = [...this.#messages, { role: 'user', content: text }];

    for (let request = 1; request <= this.#maxRequests; request++) {
      const reply = await this.#model.send(messages, this.#tools);
      messages.push({ role: 'assistant', content: reply.content });

      const calls = reply.content.filter((block) => block.type === 'tool_use');
      if (calls.length === 0) {
        this.#messages = messages;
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

  async #runTool(call: ToolUseBlock): Promise<ToolResultBlock> {
    this.#onToolCall(call);
    const result = { type: 'tool_result', tool_use_id: call.id } as const;
    try {
      const tool = this.#tools.find((candidate) => candidate.name === call.name);
      if (!tool) throw new Error(`Unknown tool "${call.name}"`);
      if (!(await this.#permissions.allows(tool, call.input))) {
        throw new Error('The user declined this tool call');
      }
      const output = await tool.run(call.input, { project: this.#project });
      return { ...result, content: truncate(output, MAX_RESULT_LENGTH) };
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      return { ...result, content: reason, is_error: true };
    }
  }
}
