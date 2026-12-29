import type { Message, Model, Reply, ToolResultBlock, ToolUseBlock } from '../model/types.ts';
import { Permissions } from '../permissions/permissions.ts';
import { truncate } from '../shared/utils/truncate.ts';
import type { Tool } from '../tools/types.ts';

const MAX_RESULT_LENGTH = 20_000;

type AgentOptions = {
  project: string;
  system?: string;
  tools?: Tool[];
  maxRequests?: number;
  onRequest?: () => void;
  onText?: (text: string) => void;
  onToolCall?: (call: ToolUseBlock) => void;
  permissions?: Permissions;
};

export class Agent {
  #model: Model;
  #project: string;
  #system: string | undefined;
  #tools: Tool[];
  #maxRequests: number;
  #onRequest: () => void;
  #onText: (text: string) => void;
  #onToolCall: (call: ToolUseBlock) => void;
  #permissions: Permissions;
  #messages: Message[] = [];

  constructor(model: Model, options: AgentOptions) {
    const { project, system, tools = [], maxRequests = 20, permissions = new Permissions() } = options;
    const { onRequest = () => {}, onText = () => {}, onToolCall = () => {} } = options;
    this.#model = model;
    this.#project = project;
    this.#system = system;
    this.#tools = tools;
    this.#maxRequests = maxRequests;
    this.#onRequest = onRequest;
    this.#onText = onText;
    this.#onToolCall = onToolCall;
    this.#permissions = permissions;
  }

  async ask(text: string, signal?: AbortSignal): Promise<Reply> {
    const messages: Message[] = [...this.#messages, { role: 'user', content: text }];

    for (let request = 1; request <= this.#maxRequests; request++) {
      this.#onRequest();
      const reply = await this.#model.send(messages, this.#tools, {
        system: this.#system,
        signal,
        onText: this.#onText,
      });
      messages.push({ role: 'assistant', content: reply.content });

      const calls = reply.content.filter((block) => block.type === 'tool_use');
      if (calls.length === 0) {
        this.#messages = [...messages];
        return reply;
      }
      if (reply.stop_reason !== 'tool_use') {
        throw new Error(`The reply was cut off during a tool call (${reply.stop_reason})`);
      }

      const results: ToolResultBlock[] = [];
      for (const call of calls) results.push(await this.#runTool(call, signal));
      messages.push({ role: 'user', content: results });
      this.#messages = [...messages];
      signal?.throwIfAborted();
    }
    throw new Error(`Stopped: no final answer after ${this.#maxRequests} requests`);
  }

  async #runTool(call: ToolUseBlock, signal?: AbortSignal): Promise<ToolResultBlock> {
    const result = { type: 'tool_result', tool_use_id: call.id } as const;
    const cancelled = { ...result, content: 'The user cancelled this', is_error: true } as const;
    if (signal?.aborted) return cancelled;

    this.#onToolCall(call);
    try {
      const tool = this.#tools.find((candidate) => candidate.name === call.name);
      if (!tool) throw new Error(`Unknown tool "${call.name}"`);
      if (!(await this.#permissions.allows(tool, call.input, signal))) {
        if (signal?.aborted) return cancelled;
        throw new Error('The user declined this tool call');
      }
      const output = await tool.run(call.input, { project: this.#project, signal });
      return { ...result, content: truncate(output, MAX_RESULT_LENGTH) };
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      return { ...result, content: reason, is_error: true };
    }
  }
}
