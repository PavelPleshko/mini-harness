import type { Approval } from '../permissions/permissions.ts';

export type ToolContext = { project: string; signal?: AbortSignal | undefined };

export interface Tool {
  name: string;
  description: string;
  input_schema: object;
  approval: Approval;
  run(input: unknown, context: ToolContext): Promise<string>;
}
