import type { AfterEdit } from '../hooks/after-edit.ts';
import { estimateTokens, totalTokens } from '../model/tokens.ts';
import type { Message, Model, Reply, ToolResultBlock, ToolUseBlock } from '../model/types.ts';
import { Approval, Permissions } from '../permissions/permissions.ts';
import { Session } from '../sessions/session.ts';
import { truncate } from '../shared/utils/truncate.ts';
import type { TrackChanges } from '../snapshots/track-changes.ts';
import type { Tool } from '../tools/types.ts';
import type { Edit } from '../undo/reverse-edit.ts';
import { Repeat, RepeatGuard } from './repeat-guard.ts';
import { SUMMARY_REQUEST, summaryMessage } from './summary.ts';

const MAX_RESULT_LENGTH = 20_000;
const SUMMARIZE_AT = 0.75;
const REPEAT_WARNING =
  'You already made this exact call and nothing has changed since. ' +
  'Try something else, or tell the user what is in the way.';
const GO_ON = 'The work so far is kept. Say "go on" to continue, or explain what to do differently.';
const EMPTY_ANSWER: Message = {
  role: 'user',
  content: 'Your last answer was empty. Finish what is left to do, then answer.',
};

type AgentOptions = {
  project: string;
  system?: string;
  tools?: Tool[];
  maxRequests?: number;
  session?: Session;
  contextWindow?: number;
  onRequest?: () => void;
  onText?: (text: string) => void;
  onToolCall?: (call: ToolUseBlock) => void;
  onSummary?: (summary: string) => void;
  onEdit?: (edit: Edit) => void;
  trackChanges?: TrackChanges;
  afterEdit?: AfterEdit | undefined;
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
  #session: Session;
  #contextWindow: number;
  #onSummary: (summary: string) => void;
  #onEdit: ((edit: Edit) => void) | undefined;
  #trackChanges: TrackChanges | undefined;
  #afterEdit: AfterEdit | undefined;
  #measured = { tokens: 0, messages: 0 };

  constructor(model: Model, options: AgentOptions) {
    const { project, system, tools = [], maxRequests = 20, permissions = new Permissions() } = options;
    const { onRequest = () => {}, onText = () => {}, onToolCall = () => {}, onSummary = () => {} } = options;
    const { session = new Session(), contextWindow = Infinity } = options;
    this.#model = model;
    this.#project = project;
    this.#system = system;
    this.#tools = tools;
    this.#maxRequests = maxRequests;
    this.#onRequest = onRequest;
    this.#onText = onText;
    this.#onToolCall = onToolCall;
    this.#permissions = permissions;
    this.#onSummary = onSummary;
    this.#onEdit = options.onEdit;
    this.#trackChanges = options.trackChanges;
    this.#afterEdit = options.afterEdit;
    this.#session = session;
    this.#contextWindow = contextWindow;
  }

  tell(text: string) {
    this.#session.append([{ role: 'user', content: text }]);
  }

  async ask(text: string, signal?: AbortSignal): Promise<Reply> {
    let unsaved: Message[] = [{ role: 'user', content: text }];
    let askedAgain = false;
    const guard = new RepeatGuard();

    for (let request = 1; request <= this.#maxRequests; request++) {
      if (this.#isNearlyFull(unsaved)) {
        await this.summarize(signal, text);
        unsaved = [];
        guard.forget();
      }
      const messages = [...this.#session.messages, ...unsaved];
      this.#onRequest();
      const reply = await this.#model.send(messages, this.#tools, {
        system: this.#system,
        signal,
        onText: this.#onText,
      });
      if (reply.content.length > 0) unsaved.push({ role: 'assistant', content: reply.content });
      const measured = { tokens: totalTokens(reply.usage), messages: this.#session.messages.length + unsaved.length };

      const calls = reply.content.filter((block) => block.type === 'tool_use');
      if (isEmpty(reply) && !askedAgain) {
        unsaved.push(EMPTY_ANSWER);
        askedAgain = true;
        continue;
      }
      if (calls.length === 0) {
        this.#session.append(unsaved);
        this.#measured = measured;
        return reply;
      }
      if (reply.stop_reason !== 'tool_use') {
        throw new Error(`The reply was cut off during a tool call (${reply.stop_reason})`);
      }

      const results: ToolResultBlock[] = [];
      let stuckOn = '';
      let lastEdit: ToolResultBlock | undefined;
      for (const call of calls) {
        const repeat = guard.check(call, this.#canChangeThings(call));
        if (repeat === Repeat.STOP) stuckOn = call.name;
        let edited = false;
        const result = stuckOn ? notRun(call) : await this.#runTool(call, signal, () => (edited = true));
        if (edited) lastEdit = result;
        if (repeat === Repeat.WARN) result.content += `\n\n${REPEAT_WARNING}`;
        results.push(result);
      }
      const checked = lastEdit && !signal?.aborted ? await this.#afterEdit?.(signal) : '';
      if (lastEdit && checked) lastEdit.content += `\n\n${checked}`;
      this.#session.append([...unsaved, { role: 'user', content: results }]);
      this.#measured = measured;
      unsaved = [];
      signal?.throwIfAborted();
      if (stuckOn) throw new Error(`Stopped: the model keeps repeating the same ${stuckOn} call. ${GO_ON}`);
    }
    throw new Error(`Stopped: no final answer after ${this.#maxRequests} requests. ${GO_ON}`);
  }

  async summarize(signal?: AbortSignal, request?: string): Promise<void> {
    if (this.#session.messages.length < 2) return;
    const summary = (await this.#writeSummary(this.#tools, signal)) ?? (await this.#writeSummary([], signal));
    if (!summary) throw new Error('The model did not write a summary');
    this.#session.replace([summaryMessage(summary, request)]);
    this.#measured = { tokens: 0, messages: 0 };
    this.#onSummary(summary);
  }

  async #writeSummary(tools: Tool[], signal?: AbortSignal): Promise<string | undefined> {
    this.#onRequest();
    const messages = [...this.#session.messages, SUMMARY_REQUEST];
    const reply = await this.#model.send(messages, tools, { system: this.#system, signal });
    if (reply.stop_reason !== 'end_turn') return undefined;
    const text = reply.content.map((block) => (block.type === 'text' ? block.text : '')).join('');
    return text.trim() || undefined;
  }

  #isNearlyFull(unsaved: Message[]): boolean {
    if (this.#session.messages.length < 2) return false;
    const { tokens, messages } = this.#measured;
    const added = [...this.#session.messages, ...unsaved].slice(messages);
    return tokens + estimateTokens(added) > this.#contextWindow * SUMMARIZE_AT;
  }

  #canChangeThings({ name }: ToolUseBlock): boolean {
    const tool = this.#tools.find((candidate) => candidate.name === name);
    return tool !== undefined && tool.approval !== Approval.NOT_NEEDED;
  }

  async #runTool(call: ToolUseBlock, signal?: AbortSignal, onEdited = () => {}): Promise<ToolResultBlock> {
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
      const output = await tool.run(call.input, {
        project: this.#project,
        signal,
        onEdit: (edit) => {
          onEdited();
          this.#onEdit?.(edit);
        },
        trackChanges: this.#trackChanges,
      });
      return { ...result, content: truncate(output, MAX_RESULT_LENGTH) };
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      return { ...result, content: reason, is_error: true };
    }
  }
}

function notRun({ id }: ToolUseBlock): ToolResultBlock {
  return { type: 'tool_result', tool_use_id: id, content: 'Not run: you keep repeating the same call', is_error: true };
}

function isEmpty({ content, stop_reason }: Reply): boolean {
  if (stop_reason !== 'end_turn') return false;
  return content.every((block) => block.type === 'thinking' || (block.type === 'text' && !block.text.trim()));
}
