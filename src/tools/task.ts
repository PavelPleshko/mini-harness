import { Agent } from '../agent/agent.ts';
import { totalTokens } from '../model/tokens.ts';
import type { Model, ToolUseBlock } from '../model/types.ts';
import { Approval } from '../permissions/permissions.ts';
import { defineTool } from './define-tool.ts';
import type { Tool } from './types.ts';

const SUBAGENT_RULES = `You are a subagent. Another agent gave you one task, and it sees only your final answer, not your work.
You can look at files but not change them.
Answer with the facts it needs: exact file names, line numbers and names from the code. Say so if you did not find something.`;

type TaskToolOptions = {
  model: Model;
  tools: Tool[];
  system: string;
  contextWindow?: number;
  onRequest?: () => void;
  onToolCall?: (call: ToolUseBlock) => void;
  onFinish?: (tokens: number) => void;
};

export function createTaskTool(options: TaskToolOptions): Tool {
  const { model, tools, system, onFinish = () => {}, ...rest } = options;
  const lookingTools = tools.filter((tool) => tool.approval === Approval.NOT_NEEDED);

  return defineTool({
    name: 'task',
    description:
      'Give a research task to a subagent. It reads files in its own context and returns only its answer. ' +
      'Use it for questions that need many files. For one or two files, read them yourself.',
    params: {
      prompt: {
        type: 'string',
        description: 'The full task. The subagent does not see this conversation, so include everything it needs.',
      },
    },
    approval: Approval.NOT_NEEDED,
    async run({ prompt }, { project, signal }) {
      const subagent = new Agent(model, {
        ...rest,
        project,
        tools: lookingTools,
        system: `${system}\n\n${SUBAGENT_RULES}`,
      });
      const reply = await subagent.ask(prompt, signal);
      const answer = reply.content.map((block) => (block.type === 'text' ? block.text : '')).join('').trim();
      if (reply.stop_reason !== 'end_turn' || !answer) throw new Error('The subagent gave no complete answer');
      onFinish(totalTokens(reply.usage));
      return answer;
    },
  });
}
