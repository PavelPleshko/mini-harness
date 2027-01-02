import { createSystemPrompt } from '../context/system-prompt.ts';
import type { AfterEdit } from '../hooks/after-edit.ts';
import type { Model, ToolUseBlock } from '../model/types.ts';
import type { Permissions } from '../permissions/permissions.ts';
import type { TrackChanges } from '../snapshots/track-changes.ts';
import type { Session } from '../sessions/session.ts';
import type { Edit } from '../undo/reverse-edit.ts';
import { tools } from '../tools/index.ts';
import { createTaskTool } from '../tools/task.ts';
import { Agent } from './agent.ts';

type CodingAgentOptions = {
  model: Model;
  project: string;
  contextWindow: number;
  permissions: Permissions;
  session?: Session;
  onRequest?: () => void;
  onText?: (text: string) => void;
  onToolCall?: (call: ToolUseBlock) => void;
  onSummary?: (summary: string) => void;
  onEdit?: (edit: Edit) => void;
  trackChanges?: TrackChanges;
  afterEdit?: AfterEdit | undefined;
  onSubagentToolCall?: (call: ToolUseBlock) => void;
  onSubagentFinish?: (tokens: number) => void;
};

export async function createCodingAgent(options: CodingAgentOptions): Promise<Agent> {
  const { model, onSubagentToolCall = () => {}, onSubagentFinish = () => {}, ...rest } = options;
  const { project, contextWindow, onRequest = () => {} } = rest;
  const system = await createSystemPrompt(project);
  const task = createTaskTool({
    model,
    tools,
    system,
    contextWindow,
    onRequest,
    onToolCall: onSubagentToolCall,
    onFinish: onSubagentFinish,
  });
  return new Agent(model, { ...rest, system, tools: [...tools, task] });
}
